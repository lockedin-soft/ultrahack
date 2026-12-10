"""Save and replay final extraction attempts against the exact prepared requests."""

import json
import math
import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from pathlib import Path
from typing import TextIO

_FORMAT_V3 = "ultrahack-extraction-responses-v3"
_FORMAT = "ultrahack-extraction-responses-v4"
_ATTEMPT_FIELDS = {"request_sha256", "output", "error", "stop"}
_CAPTURE_FIELDS = _ATTEMPT_FIELDS | {"messages", "tool", "max_charge_usd", "charged_usd"}
_DIGEST = re.compile(r"[0-9a-f]{64}")


@dataclass(frozen=True, slots=True)
class ExtractionAttempt:
    output: str | None = None
    error: str | None = None
    bound: Decimal = Decimal(0)
    charge: Decimal | None = None
    stop: str | None = None


def _request_digest(model_version: str, messages: list[dict[str, str]], tool: dict | None) -> str:
    request = {"model_version": model_version, "messages": messages, "tool": tool}
    return sha256(json.dumps(request, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _valid_request(messages: object, tool: object) -> bool:
    if not isinstance(messages, list) or not messages or not all(
        isinstance(message, dict) and message.keys() == {"role", "content"}
        and isinstance(message["role"], str) and message["role"]
        and isinstance(message["content"], str)
        for message in messages
    ):
        return False
    if tool is None:
        return True
    if not isinstance(tool, dict) or tool.get("type") != "function":
        return False
    function = tool.get("function")
    return (isinstance(function, dict) and isinstance(function.get("name"), str)
            and bool(function["name"]) and isinstance(function.get("parameters"), dict))


def _amount(value: object) -> Decimal:
    if not isinstance(value, str):
        raise ValueError("amount must be a decimal string")
    try:
        amount = Decimal(value)
    except InvalidOperation:
        raise ValueError("invalid decimal amount") from None
    if not amount.is_finite() or amount < 0:
        raise ValueError("amount must be finite and nonnegative")
    return amount


def _validate_accounting(record: dict, line_number: int) -> None:
    try:
        bound = _amount(record["max_charge_usd"])
        value = record["charged_usd"]
        charge = _amount(value) if value is not None else None
    except ValueError:
        raise ValueError(f"Invalid saved attempt accounting at line {line_number}") from None

    match record["stop"]:
        case "budget_stop" | "unbounded_route":
            valid = charge is None and not bound
        case "unconfirmed_tool_charge":
            valid = charge is None and record["tool"] is not None
        case "charge_outside_bound":
            valid = charge is not None and charge > bound
        case None:
            if charge is not None:
                valid = charge <= bound
            else:
                # A non-native provider can fail with an unknown charge.
                # A native prompt can be oversized before any charge is reserved.
                valid = record["error"] is not None and (record["tool"] is None or not bound)
        case _:
            valid = False
    if not valid:
        raise ValueError(f"Contradictory saved attempt accounting at line {line_number}")


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate key")
    return result


def _finite_float(value: str) -> float:
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("nonfinite number")
    return number


def _read_v4_line(line: str, line_number: int):
    try:
        return json.loads(line, object_pairs_hook=_unique_object, parse_float=_finite_float,
                          parse_constant=_finite_float)
    except ValueError as exc:
        raise ValueError(f"Invalid saved attempt JSON at line {line_number}: {exc}") from exc


class RecordingModel:
    def __init__(self, model, stream: TextIO):
        self.model = model
        self.version = model.version
        self.forced_tool = getattr(model, "forced_tool", False)
        self.stream = stream
        self._write({"format": _FORMAT, "model_version": self.version, "forced_tool": self.forced_tool})

    def _write(self, record: dict) -> None:
        self.stream.write(json.dumps(record, allow_nan=False) + "\n")
        self.stream.flush()

    def estimate(self, messages, **options):
        return self.model.estimate(messages, **options)

    def complete(self, messages, **options):
        return self.model.complete(messages, **options)

    def record_attempt(self, messages: list[dict[str, str]], result: ExtractionAttempt, *, tool=None) -> None:
        self._write({
            "request_sha256": _request_digest(self.version, messages, tool),
            "messages": messages, "tool": tool,
            "output": result.output, "error": result.error, "stop": result.stop,
            "max_charge_usd": str(result.bound),
            "charged_usd": None if result.charge is None else str(result.charge),
        })


class ReplayModel:
    def __init__(self, path: Path):
        self.attempts: dict[str, ExtractionAttempt] = {}
        with path.open(encoding="utf-8") as stream:
            header_line = stream.readline()
            header = json.loads(header_line)
            if isinstance(header, dict) and header.get("format") == _FORMAT:
                header = _read_v4_line(header_line, 1)
            if (not isinstance(header, dict) or header.get("format") not in (_FORMAT, _FORMAT_V3)
                    or not isinstance(version := header.get("model_version"), str) or not version
                    or type(header.get("forced_tool")) is not bool):
                raise ValueError("Invalid saved-attempt header or unsupported capture format")
            self.version = version
            self.forced_tool = header["forced_tool"]
            has_request = header["format"] == _FORMAT
            fields = _CAPTURE_FIELDS if has_request else _ATTEMPT_FIELDS
            for line_number, line in enumerate(stream, 2):
                record = _read_v4_line(line, line_number) if has_request else json.loads(line)
                if (not isinstance(record, dict) or record.keys() != fields
                        or not isinstance(digest := record["request_sha256"], str)
                        or not _DIGEST.fullmatch(digest) or digest in self.attempts):
                    raise ValueError(f"Invalid or duplicate saved attempt at line {line_number}")
                if has_request:
                    messages, tool = record["messages"], record["tool"]
                    if not _valid_request(messages, tool) or _request_digest(self.version, messages, tool) != digest:
                        raise ValueError(f"Invalid saved attempt request at line {line_number}")
                output, error, stop = record["output"], record["error"], record["stop"]
                if error is None:
                    valid = isinstance(output, str) and stop is None
                else:
                    valid = (isinstance(error, str) and bool(error) and
                             (output is None or isinstance(output, str) and stop == "charge_outside_bound") and
                             (stop is None or isinstance(stop, str) and bool(stop)))
                if not valid:
                    raise ValueError(f"Invalid saved attempt disposition at line {line_number}")
                if has_request:
                    _validate_accounting(record, line_number)
                self.attempts[digest] = ExtractionAttempt(output=output, error=error, stop=stop, charge=Decimal(0))

    def attempt(self, messages: list[dict[str, str]], *, tool=None) -> ExtractionAttempt:
        result = self.attempts.get(_request_digest(self.version, messages, tool))
        return result if result is not None else ExtractionAttempt(
            error="No saved response for this exact prompt and tool", charge=Decimal(0),
        )
