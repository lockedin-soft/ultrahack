"""Import registered crisis scenario sources through the backend HTTP API."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter, defaultdict, deque
from collections.abc import Callable, Iterable
from contextlib import ExitStack, closing
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_CEILING, Decimal, InvalidOperation, localcontext
from hashlib import file_digest, sha256
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from pathlib import Path
from typing import Protocol
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from .app.import_model import CompletionError, OpenRouter, OversizedPrompt
from .app.import_sources import Record
from .app.relevance import MAX_CHARGE_USD as MAX_DECISIONS_CHARGE_USD
from .import_dataset import (
    DATASET_ID, DEFAULT_ROOT, SCENARIOS, CorpusManifest, Source, load_manifest, parse_dataset_source, sources,
)
from .import_replay import ExtractionAttempt, RecordingModel, ReplayModel

_ZERO = Decimal(0)
_BUDGET = Decimal(1)
_CONTEXT_LIMIT = 6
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
    receipt: dict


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


def _read_source(root: Path, source: Source, expected_digest: str | None = None
                 ) -> tuple[str | None, list[Record], str | None]:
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
    if expected_digest is not None and digest != expected_digest:
        return digest, [], "source differs from the corpus audit digest"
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


def _attempt(model: _Model | ReplayModel, messages: list[dict[str, str]], spent: Decimal,
             unconfirmed: Decimal, budget: Decimal, tool: dict | None) -> ExtractionAttempt:
    if isinstance(model, ReplayModel):
        return model.attempt(messages, tool=tool)
    result = _live_attempt(model, messages, spent, unconfirmed, budget, tool)
    if isinstance(model, RecordingModel):
        try:
            model.record_attempt(messages, result, tool=tool)
        except OSError:
            return ExtractionAttempt(error="Could not save the extraction attempt", bound=result.bound,
                                     charge=result.charge, stop="capture_failed")
    return result


def _live_attempt(model: _Model, messages: list[dict[str, str]], spent: Decimal,
                  unconfirmed: Decimal, budget: Decimal, tool: dict | None) -> ExtractionAttempt:
    options = {"tool": tool} if tool is not None else {}
    try:
        bound = model.estimate(messages, **options)
        if not _valid_usd(bound):
            raise ValueError("provider charge cannot be bounded")
    except OversizedPrompt as exc:
        return ExtractionAttempt(error=str(exc) or "prompt exceeds the configured endpoint limit")
    except (ValueError, OSError) as exc:
        return ExtractionAttempt(error=str(exc) or "provider charge cannot be bounded", stop="unbounded_route")

    if _add_usd(_add_usd(spent, unconfirmed), bound) > budget:
        return ExtractionAttempt(error="next call maximum exceeds remaining budget", stop="budget_stop")

    error = None
    try:
        output, charge = model.complete(messages, **options)
    except CompletionError as exc:
        output, charge, error = None, exc.cost, str(exc)
    except (ValueError, OSError) as exc:
        return ExtractionAttempt(error=str(exc) or "provider completion failed with unknown charge", bound=bound,
                        stop="unconfirmed_tool_charge" if tool is not None else None)
    if charge is None or not _valid_usd(charge):
        return ExtractionAttempt(error="provider did not report an accountable completion charge", bound=bound,
                        stop="unconfirmed_tool_charge" if tool is not None else None)
    if charge > bound:
        return ExtractionAttempt(output, "reported provider charge exceeded the preflight bound", bound,
                        charge, "charge_outside_bound")
    return ExtractionAttempt(output, error, bound, charge)


def _request_relevance(api: _API, identifier: str, receipt: dict, *, allow_evaluation: bool) -> Decimal | None:
    path = f"/api/source-evidence/{identifier}/relevance"
    revision = receipt["input_revision"]
    try:
        if allow_evaluation:
            assessment = _call(api, "POST", path, params={"input_revision": revision})
        else:
            assessment = _call(api, "GET", f"{path}/{revision}")
        if (assessment.get("input_revision") != revision
                or assessment.get("status") not in ("pending", "failed", "completed")):
            raise _APIError("relevance request returned an invalid assessment status")
    except _APIError:
        receipt["status"] = "request_failed"
        return None

    receipt.update(status=assessment["status"], policy_version=assessment.get("policy_version"),
                   error=assessment.get("error"))
    if not allow_evaluation:
        return _ZERO
    reported = assessment.get("charged_usd")
    try:
        charge = Decimal(reported) if isinstance(reported, str) else None
    except InvalidOperation:
        return None
    return charge if _valid_usd(charge) else None


def run_import(api: _API, model: _Model | ReplayModel, root: Path | str, dataset_id: str,
               scenarios: Iterable[str], config_version: str, *, manifest: CorpusManifest | None = None,
               budget: Decimal = _BUDGET) -> dict:
    """Upload evidence, then extract and assess relevance under one per-invocation USD cap."""
    if not _valid_usd(budget) or not budget:
        raise ValueError("budget must be a positive finite USD amount")
    scenario_ids = sorted(set(scenarios))
    if dataset_id != DATASET_ID or not scenario_ids or any(scenario not in SCENARIOS for scenario in scenario_ids):
        raise ValueError("unknown registered dataset or scenario")

    root = Path(root)
    run_id = str(uuid4())
    envelope = {"run_id": run_id, "dataset_id": dataset_id, "scenario_ids": scenario_ids,
                "config_version": config_version, "model_version": model.version}
    projection_id = stop = None
    spent = unconfirmed = _ZERO
    incomplete = False
    unavailable = 0
    pinned = manifest.selected(scenario_ids) if manifest is not None else None
    files = {path: {"path": path, "expected_sha256": digest, "status": "unprocessed", "records": []}
             for path, digest in (pinned or {}).items()}
    pending: list[_Record] = []
    pending_relevance: list[tuple[str, dict]] = []
    error_message = None
    _progress(f"Import {run_id}: {dataset_id} ({', '.join(scenario_ids)})")
    try:
        inventory = [(scenario, list(sources(root, scenario, include_shared=index == 0)))
                     for index, scenario in enumerate(scenario_ids)]
        discovered = set()
        for scenario, selection in inventory:
            for source in selection:
                relative = source.path.relative_to(root).as_posix()
                if pinned is not None and relative not in pinned:
                    if source.path.is_file() or source.path.is_symlink():
                        files[relative] = {"path": relative, "scenario_id": scenario, "status": "unexpected",
                                           "error": "path is absent from the corpus audit", "records": []}
                    continue
                entry = files.setdefault(relative, {"path": relative, "status": "unprocessed", "records": []})
                entry["scenario_id"] = scenario
                discovered.add(relative)
        if pinned is not None:
            for relative in pinned.keys() - discovered:
                files[relative].update(status="missing", error="audited file is missing")

        for scenario, selection in inventory:
            for source in selection:
                relative = source.path.relative_to(root).as_posix()
                entry = files.get(relative)
                if entry is None or entry["status"] != "unprocessed":
                    continue
                expected = pinned[relative] if pinned is not None else None
                digest, records, error = _read_source(root, source, expected)
                entry.update(sha256=digest, error=error)
                if expected is not None and digest is not None and digest != expected:
                    entry.update(status="digest_mismatch", error="source differs from the corpus audit digest")
                    continue

                disposition = source.disposition if digest is not None else None
                if error is not None:
                    _progress(f"{relative!r}: {disposition or 'failed'} ({error})")
                for record in records:
                    metadata = record.metadata
                    reason = metadata.get("parse_error")
                    children = metadata.get("unavailable", [])
                    unsupported = metadata.get("unsupported_content", [])
                    receipt = {"locator": record.locator, "status": "unattempted"}
                    if children:
                        receipt["unavailable"] = children
                        unavailable += len(children)
                        for payload in children:
                            _progress(f"{relative!r} {record.locator}: unavailable {payload['kind']} "
                                      f"{payload['reference']!r} ({payload['reason']})")
                    if unsupported:
                        receipt["unsupported_content"] = unsupported
                    if reason:
                        receipt.update(status="parse_failed", error=reason)
                    elif metadata.get("record_kind") == "system":
                        receipt["status"] = "non_claim"
                    entry["records"].append(receipt)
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
                partial = any(r.get("unsupported_content") or r["status"] == "parse_failed" for r in entry["records"])
                entry["status"] = disposition or ("failed" if error else "partial" if partial else "parsed")
                if error is None:
                    _progress(f"{relative!r}: uploaded {len(records)} record(s)")
                relevance_revisions = {} if isinstance(model, ReplayModel) else uploaded.get("relevance", {})
                for identifier, record, receipt in zip(identifiers, records, entry["records"], strict=True):
                    receipt["record_id"] = identifier
                    if isinstance(relevance_revisions, dict) and (revision := relevance_revisions.get(identifier)):
                        assessment = {"status": "pending", "input_revision": revision}
                        receipt["relevance"] = assessment
                        pending_relevance.append((identifier, assessment))
                    if receipt["status"] == "unattempted":
                        available_at = None if record.metadata.get("time_uncertainty") else record.source_time
                        pending.append(_Record(identifier, relative, record.locator,
                                               (scenario, source.channel, record.conversation), available_at, receipt))

        pending.sort(key=lambda record: (record.available_at is None, record.available_at, record.path))
        histories = defaultdict(lambda: deque(maxlen=_CONTEXT_LIMIT))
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
            decision = _call(api, "GET", f"/api/source-evidence/{record.id}/extraction",
                             params={"run_id": run_id, "context_ids": context_ids})
            status = decision.get("status")
            if status in _REUSED:
                if decision.get("reconcile"):
                    key = decision.get("interpretation_key")
                    if not isinstance(key, str):
                        raise _APIError("cached extraction lookup did not return an interpretation key")
                    decision = _call(api, "POST", "/api/claims", json={"source_extraction": {
                        "run_id": run_id, "record_id": record.id, "context_ids": context_ids,
                        "interpretation_key": key, "output": None, "error": None,
                        "max_charge_usd": "0", "charged_usd": "0",
                    }})
                    status = decision.get("status")
                    if status not in (*_REUSED, "failed"):
                        raise _APIError("cached extraction submission returned an invalid response")
                incomplete |= status != "accepted"
                outcome = "reused" if status in _REUSED else status
                record.receipt.update(status=outcome, result=status, candidate_count=decision.get("candidate_count"),
                                      error=decision.get("error"))
                _progress(f"{label}: {outcome} {status}")
                continue
            messages, interpretation_key = decision.get("messages"), decision.get("interpretation_key")
            if (status != "pending" or not isinstance(messages, list)
                    or not isinstance(interpretation_key, str) or not interpretation_key):
                raise _APIError("extraction lookup returned an invalid response")

            tool = decision.get("tool")
            if tool is not None and not getattr(model, "forced_tool", False):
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
            candidate_count = saved.get("candidate_count")
            outcome = "zero_claims" if status == "accepted" and candidate_count == 0 else status
            if stop in {"budget_stop", "unbounded_route"}:
                outcome = "unattempted"
            record.receipt.update(status=outcome, candidate_count=candidate_count, error=reason)
            _progress(f"{label}: {status}" + (f" ({reason})" if reason else ""))
            if stop is not None:
                break

        if stop is None:
            for identifier, receipt in pending_relevance:
                can_evaluate = _add_usd(_add_usd(spent, unconfirmed), MAX_DECISIONS_CHARGE_USD) <= budget
                charge = _request_relevance(api, identifier, receipt, allow_evaluation=can_evaluate)
                if not can_evaluate:
                    if receipt["status"] == "completed":
                        receipt.update(max_charge_usd="0", charged_usd="0")
                    else:
                        stop = "budget_stop"
                    continue
                receipt.update(max_charge_usd=str(MAX_DECISIONS_CHARGE_USD),
                               charged_usd=str(charge) if charge is not None else None)
                if charge is None:
                    unconfirmed = _add_usd(unconfirmed, MAX_DECISIONS_CHARGE_USD)
                else:
                    spent = _add_usd(spent, charge)
                    if charge > MAX_DECISIONS_CHARGE_USD:
                        stop = "charge_outside_bound"
                        break
    except _APIError as exc:
        incomplete = True
        error_message = str(exc)
        _progress(error_message)
    except OSError:
        incomplete = True
        error_message = "Source inventory could not be read."
        for entry in files.values():
            if entry["status"] == "unprocessed":
                entry["error"] = error_message
        _progress(error_message)

    source_counts = Counter(entry["status"] for entry in files.values())
    record_counts = Counter(r["status"] for entry in files.values() for r in entry["records"])
    incomplete |= not files or any(status not in {"parsed", "excluded", "reference"} for status in source_counts)
    incomplete |= bool(record_counts["unattempted"])
    status = "incomplete" if incomplete or stop is not None else "complete"
    _progress(f"Import {run_id}: {status}" + (f" ({stop})" if stop else ""))
    return {**envelope, "status": status, "error": stop or error_message, "projection_id": projection_id,
            "corpus_revision": manifest.revision if manifest else None,
            "corpus_tree": manifest.tree if manifest else None,
            "budget_usd": str(budget),
            "spent_usd": str(spent), "unconfirmed_usd": str(unconfirmed), "unavailable_count": unavailable,
            "source_counts": {"unprocessed": 0, **source_counts}, "record_counts": dict(record_counts),
            "files": list(files.values())}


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
    parser.add_argument("--manifest", type=Path, help="check the selected file paths and digests against the corpus audit")
    parser.add_argument("--report", type=Path, help="write the file and record outcome report to a new JSON file")
    response_mode = parser.add_mutually_exclusive_group()
    response_mode.add_argument("--save-responses", type=Path, help="save extraction attempts to a private new JSONL file")
    response_mode.add_argument("--replay-responses", type=Path, help="replay exact saved responses without provider calls")
    args = parser.parse_args()

    token = os.environ.get("ULTRAHACK_IMPORT_TOKEN")
    if not token:
        parser.error("set ULTRAHACK_IMPORT_TOKEN to the backend import bearer token")
    try:
        api = _http_api(args.api_url, token)
        for output in (args.report, args.save_responses):
            if output and (DEFAULT_ROOT.name in output.resolve().parts
                           or output.resolve().is_relative_to(args.dataset_root.resolve())):
                raise ValueError("import outputs must be outside the original dataset")
        manifest = load_manifest(args.manifest) if args.manifest else None
        model = ReplayModel(args.replay_responses) if args.replay_responses else OpenRouter.from_env(forced_tool=args.forced_tool)
        with ExitStack() as stack:
            report = stack.enter_context(args.report.open("x", encoding="utf-8")) if args.report else None
            if args.save_responses:
                stream = stack.enter_context(open(args.save_responses, "x", encoding="utf-8",
                                                  opener=lambda path, flags: os.open(path, flags, 0o600)))
                model = RecordingModel(model, stream)
            result = run_import(api, model, args.dataset_root, args.dataset, args.scenario, args.config_version,
                                manifest=manifest, budget=args.budget_usd)
            files = result.pop("files")
            if report is not None:
                json.dump({**result, "files": files}, report, ensure_ascii=False, indent=2)
                report.write("\n")
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps(result))
    return 0 if result["status"] == "complete" else 1


if __name__ == "__main__":
    raise SystemExit(main())
