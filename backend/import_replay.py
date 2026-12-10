"""Save and replay final extraction attempts against the exact prepared requests."""

import json
import re
from dataclasses import dataclass
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from typing import TextIO

_FORMAT = "ultrahack-extraction-responses-v3"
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


class RecordingModel:
    def __init__(self, model, stream: TextIO):
        self.model = model
        self.version = model.version
        self.forced_tool = getattr(model, "forced_tool", False)
        self.stream = stream
        self._write({"format": _FORMAT, "model_version": self.version, "forced_tool": self.forced_tool})

    def _write(self, record: dict) -> None:
        self.stream.write(json.dumps(record) + "\n")
        self.stream.flush()

    def estimate(self, messages, **options):
        return self.model.estimate(messages, **options)

    def complete(self, messages, **options):
        return self.model.complete(messages, **options)

    def record_attempt(self, messages: list[dict[str, str]], result: ExtractionAttempt, *, tool=None) -> None:
        self._write({"request_sha256": _request_digest(self.version, messages, tool), "output": result.output,
                     "error": result.error, "stop": result.stop})


class ReplayModel:
    def __init__(self, path: Path):
        self.attempts: dict[str, ExtractionAttempt] = {}
        with path.open(encoding="utf-8") as stream:
            header = json.loads(stream.readline())
            if (not isinstance(header, dict) or header.get("format") != _FORMAT
                    or not isinstance(version := header.get("model_version"), str) or not version
                    or type(header.get("forced_tool")) is not bool):
                raise ValueError("Invalid saved-attempt header or unsupported capture format")
            self.version = version
            self.forced_tool = header["forced_tool"]
            for line_number, line in enumerate(stream, 2):
                record = json.loads(line)
                if (not isinstance(record, dict) or set(record) != {"request_sha256", "output", "error", "stop"}
                        or not isinstance(digest := record["request_sha256"], str)
                        or not _DIGEST.fullmatch(digest) or digest in self.attempts):
                    raise ValueError(f"Invalid or duplicate saved attempt at line {line_number}")
                output, error, stop = record["output"], record["error"], record["stop"]
                if error is None:
                    valid = isinstance(output, str) and stop is None
                else:
                    valid = (isinstance(error, str) and bool(error) and
                             (output is None or isinstance(output, str) and stop == "charge_outside_bound") and
                             (stop is None or isinstance(stop, str) and bool(stop)))
                if not valid:
                    raise ValueError(f"Invalid saved attempt disposition at line {line_number}")
                self.attempts[digest] = ExtractionAttempt(output=output, error=error, stop=stop, charge=Decimal(0))

    def attempt(self, messages: list[dict[str, str]], *, tool=None) -> ExtractionAttempt:
        result = self.attempts.get(_request_digest(self.version, messages, tool))
        return result if result is not None else ExtractionAttempt(
            error="No saved response for this exact prompt and tool", charge=Decimal(0),
        )
