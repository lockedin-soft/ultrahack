"""Text-only OpenRouter access for the budgeted conversational import."""

from __future__ import annotations

import json
import os
import re
from contextlib import closing
from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal, DecimalException, localcontext
from functools import cached_property
from http.client import HTTPException, HTTPSConnection
from typing import Any

from .import_tool import DOCUMENT_TOOL, FULL_MODEL, MODEL, PROFILE, PROVIDER, TOOL


TOPIC_TOOL = "propose_incident_topics"
_SLUG = r"[a-z0-9][a-z0-9._-]*"
_MILLION = 1_000_000
_RESPONSE_LIMIT = 2 * 1024 * 1024
_DISCOVERY_ERROR = "OpenRouter endpoint metadata is unavailable for the configured model."
_PRICING_ERROR = "OpenRouter cannot bound the configured endpoint's charges."
_REQUEST_ERROR = "OpenRouter completion failed."
_ACCOUNTING_ERROR = "OpenRouter did not report an accountable completion charge."
_MEDIA_PRICES = {
    "audio", "audio_output", "image", "image_output", "image_token", "input_audio_cache",
}
_UNCAPPED_PRICES = {"input_cache_write", "input_cache_write_1h", "internal_reasoning", "web_search"}
_TEXT_ROLES = {"system", "developer", "user", "assistant"}


class OversizedPrompt(ValueError):
    pass


class CompletionError(ValueError):
    def __init__(self, cost: Decimal):
        super().__init__(_REQUEST_ERROR)
        self.cost = cost

class GatewayStatus(ValueError):
    """Keep the HTTP status, never the upstream response body."""



def _usd(value: object, error: str) -> Decimal:
    if type(value) not in (int, str, Decimal):
        raise ValueError(error)
    try:
        amount = Decimal(value)
    except DecimalException:
        raise ValueError(error) from None
    if not amount.is_finite() or amount < 0:
        raise ValueError(error)
    return amount


def _request(api_key: str, path: str, error: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    method = "GET" if payload is None else "POST"
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    body = None
    if payload is not None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    try:
        # A fixed TLS host; do not follow redirects or replay failed requests.
        with closing(HTTPSConnection("openrouter.ai", timeout=30)) as connection:
            connection.request(method, f"/api/v1/{path}", body, headers)
            with connection.getresponse() as response:
                if response.status != 200:
                    raise GatewayStatus(f"{error.rstrip('.')} (HTTP {response.status}).")
                data = response.read(_RESPONSE_LIMIT + 1)
        if len(data) > _RESPONSE_LIMIT:
            raise ValueError(error)
        result = json.loads(data, parse_float=Decimal)
    except GatewayStatus:
        raise
    except (OSError, HTTPException, ValueError, DecimalException, RecursionError):
        raise ValueError(error) from None
    if not isinstance(result, dict) or result.get("error") is not None:
        raise ValueError(error)
    return result


def _endpoint_prices(pricing: object, *, allow_prompt_tiers: bool = False) -> tuple[Decimal, Decimal, Decimal]:
    if not isinstance(pricing, dict):
        raise ValueError(_PRICING_ERROR)
    overrides = pricing.get("overrides", [])
    if not isinstance(overrides, list) or (overrides and not allow_prompt_tiers):
        raise ValueError(_PRICING_ERROR)
    base = {key: value for key, value in pricing.items() if key != "overrides"}
    prompt, completion, request = _flat_prices(base)
    for tier in overrides:
        if (not isinstance(tier, dict) or type(tier.get("min_prompt_tokens")) is not int
                or tier["min_prompt_tokens"] <= 0
                or not tier.keys() <= {"min_prompt_tokens", "prompt", "completion", "input_cache_read", "request"}
                or tier.keys() == {"min_prompt_tokens"}):
            raise ValueError(_PRICING_ERROR)
        input_rate, output_rate, request_rate = _flat_prices({
            **base, **{key: value for key, value in tier.items() if key != "min_prompt_tokens"},
        })
        prompt = max(prompt, input_rate)
        completion = max(completion, output_rate)
        request = max(request, request_rate)
    return prompt, completion, request


def _flat_prices(pricing: dict) -> tuple[Decimal, Decimal, Decimal]:
    known = _MEDIA_PRICES | _UNCAPPED_PRICES | {
        "prompt", "completion", "request", "input_cache_read", "discount",
    }
    if pricing.keys() - known:
        raise ValueError(_PRICING_ERROR)
    prompt = _usd(pricing.get("prompt"), _PRICING_ERROR)
    completion = _usd(pricing.get("completion"), _PRICING_ERROR)
    request = _usd(pricing.get("request", 0), _PRICING_ERROR)
    # Cached reads can be charged at the full input rate in the bound. There
    # are no media inputs/outputs, so advertised media-only rates do not apply.
    if _usd(pricing.get("input_cache_read", 0), _PRICING_ERROR) > prompt or any(
        _usd(pricing.get(key, 0), _PRICING_ERROR) for key in _UNCAPPED_PRICES
    ):
        raise ValueError(_PRICING_ERROR)
    # Reserve the undiscounted rate; a promotional discount can disappear.
    if _usd(pricing.get("discount", 0), _PRICING_ERROR) > 1:
        raise ValueError(_PRICING_ERROR)
    return prompt, completion, request


@dataclass(frozen=True)
class _Endpoint:
    input_limit: int
    bound: Decimal
    max_price: dict[str, str]


class OpenRouter:
    def __init__(self, api_key: str, model: str, provider: str, output_tokens: int, *, forced_tool: bool = False) -> None:
        self._api_key = api_key
        self._model = model
        self._provider = provider
        self._output_tokens = output_tokens
        if forced_tool and (provider != PROVIDER or model not in (MODEL, FULL_MODEL)):
            raise ValueError(f"{PROFILE} requires {MODEL} or {FULL_MODEL} on {PROVIDER}.")
        self.forced_tool = forced_tool

    @classmethod
    def from_env(cls, *, forced_tool: bool = False) -> OpenRouter:
        """Read configuration only; discover the price before the first estimate."""
        api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
        model = os.getenv("OPENROUTER_MODEL", "").strip()
        provider = os.getenv("OPENROUTER_PROVIDER", "").strip()
        if not api_key or any(not 33 <= ord(char) <= 126 for char in api_key):
            raise ValueError("Set OPENROUTER_API_KEY to an OpenRouter API credential.")
        if not re.fullmatch(rf"{_SLUG}/{_SLUG}", model) or model.startswith("openrouter/"):
            raise ValueError("Set OPENROUTER_MODEL to a pinned, non-router model slug.")
        if not re.fullmatch(rf"{_SLUG}(?:/{_SLUG})*", provider):
            raise ValueError("Set OPENROUTER_PROVIDER to an exact provider endpoint tag.")
        try:
            output_tokens = int(os.getenv("OPENROUTER_MAX_OUTPUT_TOKENS", "4096"))
        except ValueError:
            output_tokens = 0
        if output_tokens < 1:
            raise ValueError("OPENROUTER_MAX_OUTPUT_TOKENS must be a positive integer.")
        return cls(api_key, model, provider, output_tokens, forced_tool=forced_tool)

    @property
    def version(self) -> str:
        prefix = f"{PROFILE}:" if self.forced_tool else ""
        return f"{prefix}openrouter:{self._model}@{self._provider}:max-tokens={self._output_tokens}"

    @cached_property
    def _endpoint(self) -> _Endpoint:
        data = _request(self._api_key, f"models/{self._model}/endpoints", _DISCOVERY_ERROR).get("data")
        if not isinstance(data, dict) or data.get("id") != self._model:
            raise ValueError(_DISCOVERY_ERROR)
        architecture = data.get("architecture")
        if (
            not isinstance(architecture, dict)
            or architecture.get("output_modalities") != ["text"]
            or not isinstance(architecture.get("input_modalities"), list)
            or "text" not in architecture["input_modalities"]
        ):
            raise ValueError("OpenRouter import requires an endpoint with text input and text-only output.")
        endpoints = data.get("endpoints")
        if not isinstance(endpoints, list):
            raise ValueError(_DISCOVERY_ERROR)
        matches = []
        for endpoint in endpoints:
            if not isinstance(endpoint, dict) or not isinstance(tag := endpoint.get("tag"), str):
                raise ValueError(_DISCOVERY_ERROR)
            # OpenRouter's routing tags also match descendants of a prefix.
            if tag == self._provider or tag.startswith(f"{self._provider}/"):
                matches.append(endpoint)
        if len(matches) != 1 or matches[0]["tag"] != self._provider:
            raise ValueError("OPENROUTER_PROVIDER must select exactly one endpoint for OPENROUTER_MODEL.")
        endpoint = matches[0]
        if endpoint.get("model_id") != self._model:
            raise ValueError("Set OPENROUTER_MODEL to the configured endpoint's permanent model slug.")
        parameters = endpoint.get("supported_parameters")
        if self.forced_tool:
            required = {"max_completion_tokens", "reasoning", "tools", "tool_choice", "structured_outputs"}
            zdr = _request(self._api_key, "endpoints/zdr", _DISCOVERY_ERROR).get("data")
            if (not isinstance(parameters, list) or not required <= set(parameters)
                    or not isinstance(zdr, list) or not any(
                        isinstance(route, dict) and route.get("model_id") == self._model
                        and route.get("tag") == self._provider and route.get("safety_retention") is False
                        for route in zdr
                    )):
                raise ValueError("The exact Azure endpoint does not meet the forced-tool ZDR contract.")
        elif not isinstance(parameters, list) or "max_tokens" not in parameters:
            raise ValueError("The configured OpenRouter endpoint does not advertise an output token limit.")
        elif "reasoning" in parameters or "include_reasoning" in parameters:
            raise ValueError("OpenRouter import requires an endpoint without separately metered reasoning.")
        context = endpoint.get("context_length")
        prompt_limit = endpoint.get("max_prompt_tokens")
        completion_limit = endpoint.get("max_completion_tokens")
        if type(context) is not int or context <= self._output_tokens or (
            completion_limit is not None
            and (type(completion_limit) is not int or completion_limit < self._output_tokens)
        ):
            raise ValueError("OpenRouter endpoint limits do not support OPENROUTER_MAX_OUTPUT_TOKENS.")
        input_limit = context - self._output_tokens
        if prompt_limit is not None:
            if type(prompt_limit) is not int or prompt_limit <= 0:
                raise ValueError(_DISCOVERY_ERROR)
            input_limit = min(input_limit, prompt_limit)
        prompt, completion, request = _endpoint_prices(
            endpoint.get("pricing"), allow_prompt_tiers=self.forced_tool and self._model == FULL_MODEL,
        )
        try:
            with localcontext() as ctx:
                ctx.rounding = ROUND_CEILING
                # Reserve the entire advertised context as billable input,
                # independent of byte length, framing, and tokenizer behavior.
                bound = context * prompt + self._output_tokens * completion + request
                max_price = {
                    "prompt": str(prompt * _MILLION),
                    "completion": str(completion * _MILLION),
                    "request": str(request),
                }
        except DecimalException:
            raise ValueError(_PRICING_ERROR) from None
        return _Endpoint(input_limit, bound, max_price)

    def estimate(self, messages: list[dict[str, str]], *, tool: dict | None = None) -> Decimal:
        if self.forced_tool != (tool is not None):
            raise ValueError("Import extraction profile does not match the endpoint configuration.")
        if not messages:
            raise ValueError("OpenRouter import requires a nonempty text prompt.")
        # This is an admission check, not a tokenizer or a billing estimate.
        # Leave room for chat framing while reserving the full context above.
        size = 128 + 32 * len(messages)
        if tool is not None:
            size += len(json.dumps(tool, ensure_ascii=True)) + 128
        for message in messages:
            if not isinstance(message, dict) or message.keys() != {"role", "content"}:
                raise ValueError("OpenRouter import accepts only plain text messages.")
            role, content = message["role"], message["content"]
            if not isinstance(role, str) or role not in _TEXT_ROLES or not isinstance(content, str):
                raise ValueError("OpenRouter import accepts only plain text messages.")
            try:
                size += len(content) if content.isascii() else len(content.encode("utf-8"))
            except UnicodeError:
                raise ValueError("OpenRouter prompt contains invalid text encoding.") from None
        endpoint = self._endpoint
        if size > endpoint.input_limit:
            raise OversizedPrompt("OpenRouter prompt is too large for the configured endpoint.")
        return endpoint.bound

    def complete(self, messages: list[dict[str, str]], *, tool: dict | None = None) -> tuple[str, Decimal]:
        self.estimate(messages, tool=tool)
        name = tool["function"]["name"] if tool is not None else None
        if tool is not None and name not in (TOOL, DOCUMENT_TOOL, TOPIC_TOOL):
            raise ValueError("Unrecognized import proposal tool.")
        payload = {
            "model": self._model,
            "messages": messages,
            "max_tokens": self._output_tokens,
            "stream": False,
            "plugins": [],
            "provider": {
                "only": [self._provider],
                "allow_fallbacks": False,
                "require_parameters": True,
                "max_price": self._endpoint.max_price,
            },
        }
        if tool is not None:
            del payload["max_tokens"]
            payload.update(max_completion_tokens=self._output_tokens, reasoning={"effort": "none"},
                           tools=[tool], tool_choice={"type": "function", "function": {"name": name}})
            payload["provider"].update(zdr=True, data_collection="deny")
        result = _request(self._api_key, "chat/completions", _REQUEST_ERROR, payload)
        usage = result.get("usage")
        if not isinstance(usage, dict) or usage.get("is_byok") is True:
            raise ValueError(_ACCOUNTING_ERROR)
        # The account charge includes applicable discounts and cache usage.
        # Do not substitute upstream cost details or recompute from token counts.
        cost = _usd(usage.get("cost"), _ACCOUNTING_ERROR)
        choices = result.get("choices")
        if result.get("model") != self._model or not isinstance(choices, list) or len(choices) != 1:
            raise CompletionError(cost)
        choice = choices[0]
        if (not isinstance(choice, dict) or choice.get("finish_reason") != ("tool_calls" if tool else "stop")
                or choice.get("error") is not None):
            raise CompletionError(cost)
        message = choice.get("message")
        if tool is not None:
            if (result.get("provider") != "Azure" or type(usage.get("completion_tokens")) is not int
                    or not 0 <= usage["completion_tokens"] <= self._output_tokens):
                raise CompletionError(cost)
            calls = message.get("tool_calls") if isinstance(message, dict) else None
            if not isinstance(calls, list) or len(calls) != 1 or not isinstance(calls[0], dict):
                raise CompletionError(cost)
            call = calls[0]
            function = call.get("function")
            if (call.get("type") != "function" or not isinstance(function, dict) or function.get("name") != name
                    or not isinstance(arguments := function.get("arguments"), str)):
                raise CompletionError(cost)
            return arguments, cost  # Never parse and re-encode native arguments before the strict backend decoder.
        if not isinstance(message, dict) or not isinstance(text := message.get("content"), str) or not text.strip():
            raise CompletionError(cost)
        return text, cost
