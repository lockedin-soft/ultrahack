"""Import registered crisis scenario sources through the backend HTTP API."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_CEILING, Decimal, localcontext
from hashlib import file_digest, sha256
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from pathlib import Path
from typing import Protocol
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from .app.import_model import CompletionError, OpenRouter, OversizedPrompt
from .app.import_sources import Record
from .import_dataset import DATASET_ID, DEFAULT_ROOT, SCENARIOS, Source, parse_dataset_source, sources

_ZERO = Decimal(0)
_BUDGET = Decimal(1)
_REUSED = ("accepted", "rejected_candidates")
_API = Callable[..., dict]


class _Model(Protocol):
    @property
    def version(self) -> str: ...

    def estimate(self, messages: list[dict[str, str]]) -> Decimal: ...

    def complete(self, messages: list[dict[str, str]]) -> tuple[str, Decimal | None]: ...


class _APIError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class _Record:
    id: str
    path: str
    locator: str
    conversation: tuple[str, str, str]
    available_at: datetime | None


@dataclass(frozen=True, slots=True)
class _Attempt:
    output: str | None = None
    error: str | None = None
    bound: Decimal = _ZERO
    charge: Decimal | None = None
    stop: str | None = None


def _progress(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def _check_text(value: object) -> None:
    if isinstance(value, str):
        if "\0" in value:
            raise ValueError("source text contains a NUL character")
        if not value.isascii():
            value.encode("utf-8")
    elif isinstance(value, dict):
        for key, item in value.items():
            _check_text(key)
            _check_text(item)
    elif isinstance(value, list):
        for item in value:
            _check_text(item)


_SOURCE_REASONS = {
    "excluded": "dataset README or OS metadata",
    "reference": "handled by shared reference registration",
    "unsupported": "no reader for this artifact format in the registered dataset",
}


def _read_source(root: Path, source: Source) -> tuple[str | None, list[Record], str | None]:
    path = source.path
    if path.is_symlink():
        return None, [], "symbolic links are not read as dataset evidence"
    try:
        if source.disposition is not None:
            with path.open("rb") as stream:
                return file_digest(stream, "sha256").hexdigest(), [], _SOURCE_REASONS[source.disposition]
        raw = path.read_bytes()
    except (FileNotFoundError, IsADirectoryError):
        return None, [], "registered source is missing or its channel contains no source files"
    except OSError:
        return None, [], "registered source could not be read"

    digest = sha256(raw).hexdigest()
    try:
        records = parse_dataset_source(root, path, source.channel, raw)
        if not records:
            raise ValueError("source did not contain any readable records")
        for record in records:
            _check_text(record.locator)
            _check_text(record.conversation)
            _check_text(record.body)
            _check_text(record.source_time_text)
            _check_text(record.metadata)
    except UnicodeError:
        return digest, [], "source is not valid UTF-8"
    except (ValueError, RecursionError, OverflowError) as exc:
        return digest, [], str(exc) or "source could not be parsed"
    return digest, records, None


def _call(api: _API, method: str, path: str, **kwargs) -> dict:
    # The injected transport has no required exception type. Stop on failure;
    # the backend may already have committed a POST with a lost response.
    try:
        response = api(method, path, **kwargs)
    except _APIError:
        raise
    except Exception as exc:
        raise _APIError(f"{method} {path} failed ({type(exc).__name__})") from exc
    if not isinstance(response, dict):
        raise _APIError(f"{method} {path} returned an invalid response")
    return response


def _add_usd(left: Decimal, right: Decimal) -> Decimal:
    if not left:
        return right
    if not right:
        return left
    with localcontext() as context:
        # Never round a running total down when admitting another paid call.
        context.rounding = ROUND_CEILING
        return left + right


def _valid_usd(amount: object) -> bool:
    return isinstance(amount, Decimal) and amount.is_finite() and amount >= 0


def _attempt(model: _Model, messages: list[dict[str, str]], spent: Decimal, unconfirmed: Decimal,
             budget: Decimal, tool: dict | None) -> _Attempt:
    options = {"tool": tool} if tool is not None else {}
    try:
        bound = model.estimate(messages, **options)
        if not _valid_usd(bound):
            raise ValueError("provider charge cannot be bounded")
    except OversizedPrompt as exc:
        return _Attempt(error=str(exc) or "prompt exceeds the configured endpoint limit")
    except (ValueError, OSError) as exc:
        return _Attempt(error=str(exc) or "provider charge cannot be bounded", stop="unbounded_route")

    if _add_usd(_add_usd(spent, unconfirmed), bound) > budget:
        return _Attempt(error="next call maximum exceeds remaining budget", stop="budget_stop")

    error = None
    try:
        output, charge = model.complete(messages, **options)
    except CompletionError as exc:
        output, charge, error = None, exc.cost, str(exc)
    except (ValueError, OSError) as exc:
        return _Attempt(error=str(exc) or "provider completion failed with unknown charge", bound=bound,
                        stop="unconfirmed_tool_charge" if tool is not None else None)
    if charge is None or not _valid_usd(charge):
        return _Attempt(error="provider did not report an accountable completion charge", bound=bound,
                        stop="unconfirmed_tool_charge" if tool is not None else None)
    if charge > bound:
        return _Attempt(output, "reported provider charge exceeded the preflight bound", bound,
                        charge, "charge_outside_bound")
    return _Attempt(output, error, bound, charge)


def run_import(api: _API, model: _Model, root: Path | str, dataset_id: str,
               scenarios: Iterable[str], config_version: str, *, budget: Decimal = _BUDGET) -> dict:
    """Upload evidence, then synchronously extract under the per-invocation USD cap."""
    if not _valid_usd(budget) or not budget:
        raise ValueError("budget must be a positive finite USD amount")
    scenario_ids = sorted(set(scenarios))
    if dataset_id != DATASET_ID or not scenario_ids or any(scenario not in SCENARIOS for scenario in scenario_ids):
        raise ValueError("unknown registered dataset or scenario")

    root = Path(root)
    run_id = str(uuid4())
    envelope = {"run_id": run_id, "dataset_id": dataset_id, "scenario_ids": scenario_ids,
                "config_version": config_version, "model_version": model.version,
                "context_policy": "all-earlier-v1"}
    projection_id = stop = None
    spent = unconfirmed = _ZERO
    incomplete = False
    unavailable = 0
    counts = Counter()
    selected = 0
    pending: list[_Record] = []
    _progress(f"Import {run_id}: {dataset_id} ({', '.join(scenario_ids)})")
    try:
        inventory = [(scenario, list(sources(root, scenario, include_shared=index == 0)))
                     for index, scenario in enumerate(scenario_ids)]
        selected = sum(len(selection) for _, selection in inventory)
        for scenario, selection in inventory:
            for source in selection:
                relative = source.path.relative_to(root).as_posix()
                digest, records, error = _read_source(root, source)
                disposition = source.disposition if digest is not None else None
                if error is not None:
                    incomplete |= disposition not in {"excluded", "reference"}
                    _progress(f"{relative!r}: {disposition or 'failed'} ({error})")
                uploaded = _call(api, "POST", "/api/source-evidence", json={
                    **envelope, "scenario_id": scenario, "path": relative, "channel": source.channel,
                    "sha256": digest, "disposition": disposition, "error": error, "records": [
                        {"locator": r.locator, "conversation": r.conversation, "body": r.body,
                         "source_time": r.source_time.isoformat() if r.source_time is not None else None,
                         "source_time_text": r.source_time_text, "metadata": r.metadata}
                        for r in records
                    ],
                })
                projection, identifiers = uploaded.get("projection_id"), uploaded.get("record_ids")
                if (not isinstance(projection, str) or not projection
                        or not isinstance(identifiers, list) or len(identifiers) != len(records)
                        or any(not isinstance(identifier, str) or not identifier for identifier in identifiers)):
                    raise _APIError("source-evidence upload returned invalid projection or record IDs")
                if projection_id is not None and projection != projection_id:
                    raise _APIError("source-evidence uploads returned different projections")
                projection_id = projection
                partial = False
                if error is None:
                    _progress(f"{relative!r}: uploaded {len(records)} record(s)")
                for identifier, record in zip(identifiers, records):
                    metadata = record.metadata
                    for payload in metadata.get("unavailable", []):
                        unavailable += 1
                        _progress(f"{relative!r} {record.locator}: unavailable {payload['kind']} "
                                  f"{payload['reference']!r} ({payload['reason']})")
                    for reason in metadata.get("unsupported_content", []):
                        partial = incomplete = True
                        _progress(f"{relative!r} {record.locator}: unsupported content ({reason})")
                    if reason := metadata.get("parse_error"):
                        partial = incomplete = True
                        _progress(f"{relative!r} {record.locator}: {reason}")
                    elif metadata.get("record_kind") != "system":
                        available_at = None if metadata.get("time_uncertainty") else record.source_time
                        pending.append(_Record(identifier, relative, record.locator,
                                               (scenario, source.channel, record.conversation), available_at))
                counts[disposition or ("failed" if error else "partial" if partial else "parsed")] += 1

        pending.sort(key=lambda record: (record.available_at is None, record.available_at, record.path))
        histories: dict[tuple[str, str, str], list[str]] = defaultdict(list)
        earlier = 0
        for index, record in enumerate(pending):
            context_ids = []
            if record.available_at is not None:
                # Promote only strictly earlier evidence; tied records cannot cite one another.
                while earlier < index and pending[earlier].available_at < record.available_at:
                    prior = pending[earlier]
                    histories[prior.conversation].append(prior.id)
                    earlier += 1
                context_ids = list(histories[record.conversation])
            label = f"{record.path!r} {record.locator}"
            decision = _call(api, "POST", f"/api/source-evidence/{record.id}/extraction",
                             json={"run_id": run_id, "context_ids": context_ids})
            status = decision.get("status")
            if status in _REUSED:
                incomplete |= status == "rejected_candidates"
                _progress(f"{label}: reused {status}")
                continue
            messages, interpretation_key = decision.get("messages"), decision.get("interpretation_key")
            if (status != "pending" or not isinstance(messages, list)
                    or not isinstance(interpretation_key, str) or not interpretation_key):
                raise _APIError("extraction lookup returned an invalid response")

            tool = decision.get("tool")
            if tool is not None and (not isinstance(model, OpenRouter) or not model.forced_tool):
                raise _APIError("forced-tool extraction requires the configured forced-tool client")
            attempt = _attempt(model, messages, spent, unconfirmed, budget, tool)
            stop = attempt.stop
            if attempt.charge is None:
                unconfirmed = _add_usd(unconfirmed, attempt.bound)
            else:
                spent = _add_usd(spent, attempt.charge)
            saved = _call(api, "POST", "/api/claims", json={"source_extraction": {
                "run_id": run_id, "record_id": record.id, "context_ids": context_ids,
                "interpretation_key": interpretation_key,
                "output": attempt.output, "error": attempt.error, "max_charge_usd": str(attempt.bound),
                "charged_usd": None if attempt.charge is None else str(attempt.charge),
            }})
            status = saved.get("status")
            if status not in (*_REUSED, "failed"):
                raise _APIError("extraction submission returned an invalid response")
            reason = attempt.error or saved.get("error")
            incomplete |= status != "accepted" or reason is not None
            _progress(f"{label}: {status}" + (f" ({reason})" if reason else ""))
            if stop is not None:
                break
    except _APIError as exc:
        incomplete = True
        _progress(str(exc))
    except OSError:
        incomplete = True
        _progress("Source inventory could not be read.")

    status = "incomplete" if incomplete or stop is not None else "complete"
    _progress(f"Import {run_id}: {status}" + (f" ({stop})" if stop else ""))
    return {"status": status, "error": stop, "run_id": run_id, "projection_id": projection_id,
            "budget_usd": str(budget),
            "spent_usd": str(spent), "unconfirmed_usd": str(unconfirmed), "unavailable_count": unavailable,
            "source_counts": {**counts, "unprocessed": selected - counts.total()}}


def _http_api(base_url: str, token: str) -> _API:
    url = urlsplit(base_url)
    if (url.scheme not in {"http", "https"} or not url.hostname or url.username is not None
            or url.query or url.fragment):
        raise ValueError("--api-url must be an HTTP(S) base URL without credentials, query, or fragment")
    host, port = url.hostname, url.port
    prefix = url.path.rstrip("/")
    connection_type = HTTPSConnection if url.scheme == "https" else HTTPConnection

    def request(method: str, path: str, *, json: dict | None = None, params: dict | None = None) -> dict:
        return _http_request(connection_type, host, port, token, method, prefix + path, json, params)

    return request


def _http_request(connection_type: type[HTTPConnection], host: str, port: int | None, token: str, method: str,
                  path: str, payload: dict | None, params: dict | None) -> dict:
    if params:
        path += "?" + urlencode(params, doseq=True)
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    body = None
    try:
        if payload is not None:
            body = json.dumps(payload, allow_nan=False).encode("ascii")
            headers["Content-Type"] = "application/json"
        # A redirect is an error, never a request to forward credentials or replay a POST.
        with closing(connection_type(host, port, timeout=30)) as connection:
            connection.request(method, path, body, headers)
            with connection.getresponse() as response:
                if not 200 <= response.status < 300:
                    raise _APIError(f"{method} {path} returned HTTP {response.status}")
                return json.loads(response.read())
    except (OSError, HTTPException, ValueError, RecursionError) as exc:
        raise _APIError(f"{method} {path} failed ({type(exc).__name__})") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-url", required=True)
    parser.add_argument("--dataset", required=True, choices=[DATASET_ID])
    parser.add_argument("--scenario", required=True, action="append", choices=SCENARIOS)
    parser.add_argument("--config-version", required=True)
    parser.add_argument("--dataset-root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--budget-usd", type=Decimal, default=_BUDGET, help="cap confirmed plus reserved USD for this run")
    parser.add_argument("--forced-tool", action="store_true", help="use the pinned native evidence proposal tool")
    args = parser.parse_args()

    token = os.environ.get("ULTRAHACK_IMPORT_TOKEN")
    if not token:
        parser.error("set ULTRAHACK_IMPORT_TOKEN to the backend import bearer token")
    try:
        api = _http_api(args.api_url, token)
        model = OpenRouter.from_env(forced_tool=args.forced_tool)
        if not _valid_usd(args.budget_usd) or not args.budget_usd:
            raise ValueError("budget must be a positive finite USD amount")
    except ValueError as exc:
        parser.error(str(exc))
    result = run_import(api, model, args.dataset_root, args.dataset, args.scenario, args.config_version, budget=args.budget_usd)
    print(json.dumps(result))
    return 0 if result["status"] == "complete" else 1


if __name__ == "__main__":
    raise SystemExit(main())
