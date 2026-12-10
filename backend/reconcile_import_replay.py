"""Reconcile a complete pinned S2 capture with its clean replay reports."""

import argparse
from collections import Counter
from decimal import Decimal, DecimalException
from hashlib import sha256
import json
from pathlib import Path
import re
from uuid import UUID

from .app.import_evidence import _parse_number, _parse_object, _reject_constant
from .app.import_tool import DOCUMENT_TOOL, TOOL
from .import_conversations import _SOURCE_REASONS, _add_usd
from .import_dataset import DATASET_ID, SCENARIOS, CorpusManifest, load_manifest
from .import_replay import ReplayModel, _read_v4_line, _request_digest

_SCENARIO = "SYN-2027-S2"
_FOLDER = SCENARIOS[_SCENARIO]
_REVISION = "5f3a067cd4233507314f5909f539fea288f8a11b"
_TREE = "653f0d129cd8ad86abb5ed47318ce78cf080a211"
_INVENTORY = "94ef0568d96185e919e83a71a6342ca207aae921119dee59a82d6c8b766311f8"
_EXCLUDED = {".DS_Store", "README.md", f"{_FOLDER}/README.md"}
_REFERENCES = {"grid/Belgium.geo.json", "grid/Belgium_synthetic_named.geo.json", "grid/circuits.csv",
               "grid/stations.csv", f"{_FOLDER}/roster_crisis_contacts.csv"}
_OMISSION_PATH = f"{_FOLDER}/email/0932_EXERCISE_Press_release_09_30_restoration.eml"
_OMISSION = [{"kind": "inline_translation", "reference": "NL/FR",
              "evidence": "NL/FR attached in mail body below", "reason": "not_in_message_body"}]
_RECORD_ID = re.compile(r"[0-9a-f]{64}")
_TERMINAL = {"accepted", "zero_claims", "rejected_candidates"}


def _require(condition, label):
    if not condition:
        raise ValueError(label)


def _amount(raw):
    _require(isinstance(raw, str), "Invalid USD total")
    try:
        value = Decimal(raw)
    except DecimalException:
        raise ValueError("Invalid USD total") from None
    _require(value.is_finite() and value >= 0, "Invalid USD total")
    return value


def _identifier(value):
    try:
        return UUID(value) if isinstance(value, str) else None
    except ValueError:
        return None


def _report_records(report, manifest, selected):
    _require(isinstance(report, dict), "Invalid import report")
    _require(report.get("scenario_ids") == [_SCENARIO] and report.get("dataset_id") == DATASET_ID
             and report.get("config_version") == "grid-v1", "Unexpected S2 report scope")
    _require((report.get("corpus_revision"), report.get("corpus_tree")) == (manifest.revision, manifest.tree),
             "Report does not match the pinned corpus revision")
    run_id = _identifier(report.get("run_id"))
    projection_id = _identifier(report.get("projection_id"))
    _require(run_id is not None and projection_id is not None and run_id != projection_id,
             "Missing or invalid run/projection identifier")
    _require(report.get("error") is None, "Import stopped before reconciliation")
    spent = _amount(report.get("spent_usd"))
    budget = _amount(report.get("budget_usd"))
    _require(budget > 0 and spent <= budget and _amount(report.get("unconfirmed_usd")) == 0,
             "Import spend is unconfirmed or outside its ceiling")

    records, seen_paths = {}, set()
    file_counts, record_counts = Counter(), Counter()
    _require(isinstance(files := report.get("files"), list) and len(files) == 113, "Unexpected S2 file count")
    for entry in files:
        _require(isinstance(entry, dict) and isinstance(path := entry.get("path"), str)
                 and path in selected and path not in seen_paths, "Unexpected or duplicate S2 path")
        seen_paths.add(path)
        disposition = "excluded" if path in _EXCLUDED else "reference" if path in _REFERENCES else "parsed"
        _require(entry.get("scenario_id") == _SCENARIO and entry.get("status") == disposition
                 and entry.get("error") == _SOURCE_REASONS.get(disposition), "Unexpected S2 file disposition")
        _require(entry.get("sha256") == selected[path] == entry.get("expected_sha256"), "S2 file digest mismatch")
        file_counts[disposition] += 1
        entries = entry.get("records")
        _require(isinstance(entries, list) and (disposition == "parsed" or not entries), "Invalid S2 file records")
        seen_locators = set()
        for record in entries:
            _require(isinstance(record, dict), "Invalid S2 record")
            identifier, locator = record.get("record_id"), record.get("locator")
            _require(isinstance(identifier, str) and _RECORD_ID.fullmatch(identifier) and identifier not in records
                     and isinstance(locator, str) and locator and locator not in seen_locators,
                     "Missing or duplicate S2 record identity")
            seen_locators.add(locator)
            status = record.get("status")
            count, error = record.get("candidate_count"), record.get("error")
            if status == "non_claim":
                _require(count is None and error is None, "System record has an extraction outcome")
            else:
                _require(isinstance(status, str) and status in _TERMINAL,
                         "Missing fresh terminal S2 extraction receipt")
                _require(type(count) is int and count >= 0 and (count == 0) == (status == "zero_claims"),
                         "S2 candidate count contradicts its receipt")
                if status == "rejected_candidates":
                    _require(isinstance(error, str) and bool(error), "Rejected S2 receipt has no reason")
                else:
                    _require(error is None, "Accepted S2 receipt has an error")
            expected_omission = _OMISSION if path == _OMISSION_PATH and locator == "mime:1" else []
            _require(record.get("unavailable", []) == expected_omission and not record.get("unsupported_content"),
                     "Unexpected S2 unavailable or unsupported record content")
            records[identifier] = (path, locator, status, count, error, expected_omission)
            record_counts[status] += 1

    _require(seen_paths == selected.keys()
             and file_counts == {"parsed": 105, "reference": 5, "excluded": 3}
             and report.get("source_counts") == {"unprocessed": 0, **file_counts},
             "S2 inventory does not reconcile")
    _require(len(records) == 553 and record_counts["non_claim"] == 10
             and report.get("record_counts") == dict(record_counts), "S2 receipt totals do not reconcile")
    _require(report.get("unavailable_count") == 1
             and sum(bool(row[5]) for row in records.values()) == 1
             and not any(row[5] and row[2] == "non_claim" for row in records.values()),
             "The known S2 unavailable payload does not reconcile")
    status = "incomplete" if record_counts["rejected_candidates"] else "complete"
    _require(report.get("status") == status, "S2 report status contradicts its record outcomes")
    return run_id, projection_id, records, record_counts, spent, budget


def _verify_baseline(baseline, manifest, selected, report_records):
    _require(isinstance(baseline, dict) and baseline.get("dataset_id") == DATASET_ID
             and baseline.get("scenario_ids") == list(SCENARIOS) and baseline.get("config_version") == "grid-v1"
             and (baseline.get("corpus_revision"), baseline.get("corpus_tree")) == (manifest.revision, manifest.tree)
             and baseline.get("status") == "complete" and baseline.get("error") is None
             and _amount(baseline.get("spent_usd")) == _amount(baseline.get("unconfirmed_usd")) == 0,
             "Expected a complete offline three-scenario baseline")
    files = baseline.get("files")
    _require(isinstance(files, list) and len(files) == len(manifest.digests), "Baseline inventory is incomplete")
    paths, records = set(), {}
    for entry in files:
        _require(isinstance(entry, dict) and isinstance(path := entry.get("path"), str)
                 and path in manifest.digests and path not in paths
                 and entry.get("sha256") == manifest.digests[path], "Baseline file inventory does not reconcile")
        paths.add(path)
        if path not in selected:
            continue
        _require(isinstance(entries := entry.get("records"), list), "Baseline records are incomplete")
        for record in entries:
            _require(isinstance(record, dict) and isinstance(identifier := record.get("record_id"), str)
                     and identifier not in records and record.get("status") in ("accepted", "zero_claims", "non_claim"),
                     "Unexpected or duplicate baseline record")
            records[identifier] = (path, record.get("locator"), record["status"] == "non_claim",
                                   record.get("unavailable", []))
    expected = {identifier: (row[0], row[1], row[2] == "non_claim", row[5])
                for identifier, row in report_records.items()}
    _require(records == expected, "S2 records differ from the offline baseline")


def _check_capture(path, model_version, records, budget):
    try:
        model = ReplayModel(path)
        _require(model.forced_tool and model.version == model_version, "Capture model or route differs")
        seen, spent = set(), Decimal(0)
        with path.open(encoding="utf-8") as stream:
            header = _read_v4_line(stream.readline(), 1)
            _require(header["format"] == "ultrahack-extraction-responses-v4",
                     "Reconciliation requires a v4 request capture")
            for number, line in enumerate(stream, 2):
                row = _read_v4_line(line, number)
                messages, tool = row["messages"], row["tool"]
                request_digest = _request_digest(model_version, messages, tool)
                current = json.loads(messages[1]["content"])["current"]
                identifier = current["record_id"]
                _require(messages[1]["role"] == "user" and isinstance(tool, dict)
                         and tool["function"]["name"] in {TOOL, DOCUMENT_TOOL}
                         and request_digest == row["request_sha256"]
                         and identifier in records and identifier not in seen
                         and current["locator"] == records[identifier][1],
                         "Capture request does not match a unique eligible S2 record")
                attempt = model.attempts[request_digest]
                _require(attempt.error is None and attempt.stop is None and isinstance(attempt.output, str)
                         and attempt.output == row["output"] and row["error"] is None and row["stop"] is None,
                         "S2 capture includes a failed or stopped provider attempt")
                arguments = json.loads(attempt.output, parse_constant=_reject_constant,
                                       parse_float=_parse_number, object_pairs_hook=_parse_object)
                _require(isinstance(arguments, dict) and arguments.keys() == {"candidates"}
                         and isinstance(arguments["candidates"], list), "Invalid native tool argument envelope")
                bound, charge = _amount(row["max_charge_usd"]), _amount(row["charged_usd"])
                _require(charge <= bound and _add_usd(spent, bound) <= budget,
                         "S2 capture exceeded its reported spend ceiling")
                spent = _add_usd(spent, charge)
                seen.add(identifier)
        _require(seen == records.keys() and len(model.attempts) == len(seen),
                 "S2 capture does not cover every eligible record")
        return spent
    except (OSError, ValueError, TypeError, KeyError, IndexError, DecimalException, RecursionError):
        # Capture diagnostics must not print source content or provider responses.
        raise ValueError("Invalid or incomplete S2 request capture") from None


def reconcile_s2_replay(manifest: CorpusManifest, live_report: dict, replay_report: dict, capture_path: Path, *,
                        baseline_report: dict | None = None, expected_model_version: str | None = None,
                        approved_budget_usd: str | Decimal | None = None) -> dict:
    """Verify coverage, exact terminal receipts, and recorded spend without a provider call."""
    inventory = json.dumps(manifest.digests, sort_keys=True, separators=(",", ":")).encode("ascii")
    _require((manifest.revision, manifest.tree) == (_REVISION, _TREE)
             and len(manifest.digests) == 309 and sha256(inventory).hexdigest() == _INVENTORY,
             "Manifest does not match the pinned LOCK-30 inventory")
    selected = manifest.selected([_SCENARIO])
    live_run, live_projection, live, counts, spent, budget = _report_records(live_report, manifest, selected)
    replay_run, replay_projection, replay, _, replay_spent, _ = _report_records(replay_report, manifest, selected)
    _require(len({live_run, live_projection, replay_run, replay_projection}) == 4,
             "Replay used the original run or projection")
    model_version = live_report.get("model_version")
    _require(isinstance(model_version, str) and bool(model_version)
             and replay_report.get("model_version") == model_version, "Replay model or route differs")
    if expected_model_version is not None:
        _require(model_version == expected_model_version, "S2 model or route differs from the approved version")
    if approved_budget_usd is not None:
        _require(budget == _amount(str(approved_budget_usd)), "S2 spend ceiling differs from the approved budget")
    _require(live == replay, "Replay receipts differ from the original S2 receipts")
    if baseline_report is not None:
        _verify_baseline(baseline_report, manifest, selected, live)
    _require(replay_spent == 0, "Replay reported provider spend")
    eligible = {identifier: row for identifier, row in live.items() if row[2] != "non_claim"}
    _require(_check_capture(capture_path, model_version, eligible, budget) == spent,
             "Capture charges differ from the original S2 report")
    return {"scenario_id": _SCENARIO, "file_count": len(selected), "readable_count": len(live),
            "eligible_count": len(eligible), "non_claim_count": counts["non_claim"], "unavailable_count": 1,
            "record_counts": dict(counts), "spent_usd": str(spent), "replay_spent_usd": str(replay_spent)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--live-report", type=Path, required=True)
    parser.add_argument("--replay-report", type=Path, required=True)
    parser.add_argument("--capture", type=Path, required=True)
    parser.add_argument("--baseline-report", type=Path, required=True)
    parser.add_argument("--expected-model-version", required=True)
    parser.add_argument("--approved-budget-usd", required=True)
    args = parser.parse_args()
    try:
        manifest = load_manifest(args.manifest)
        live = json.loads(args.live_report.read_text(encoding="utf-8"))
        replay = json.loads(args.replay_report.read_text(encoding="utf-8"))
        baseline = json.loads(args.baseline_report.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        parser.error("Could not read the pinned manifest or import reports")
    try:
        _require(isinstance(baseline, dict), "Invalid offline baseline report")
        result = reconcile_s2_replay(manifest, live, replay, args.capture, baseline_report=baseline,
                                     expected_model_version=args.expected_model_version,
                                     approved_budget_usd=args.approved_budget_usd)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
