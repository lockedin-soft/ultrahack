"""Prepare the private evidence packet for manual review of the eight S2 cases."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path

from .app.import_evidence import _parse_number, _parse_object, _reject_constant
from .app.import_interpretation import candidate_parts
from .app.import_tool import DOCUMENT_TOOL, TOOL, remove_omitted_slots
from .import_dataset import DATASET_ID, DEFAULT_ROOT
from .import_replay import ReplayModel, _FORMAT, _read_v4_line, _request_digest


_SCENARIO = "SYN-2027-S2"
_DEFAULT_LABELS = Path(__file__).resolve().parents[1] / "tests" / "reviewed-extraction-cases.json"
_TERMINAL = {"accepted", "zero_claims", "rejected_candidates"}


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _records_by_source(report, wanted):
    sources = {}
    seen_ids = set()
    for entry in report["files"]:
        for record in entry["records"]:
            key = (entry["path"], entry["sha256"], record["locator"])
            if key not in wanted:
                continue
            record_id = record["record_id"]
            _require(key not in sources and record_id not in seen_ids, "Duplicate reviewed record in run report")
            _require(entry["scenario_id"] == _SCENARIO and entry["status"] == "parsed"
                     and record["status"] in _TERMINAL, "Reviewed record has no fresh terminal receipt")
            sources[key] = record
            seen_ids.add(record_id)
    _require(sources.keys() == wanted, "Run report lacks a reviewed path, digest, or locator")
    return sources


def _native_json(raw):
    return json.loads(raw, parse_constant=_reject_constant,
                      parse_float=_parse_number, object_pairs_hook=_parse_object)


def _capture_rows(path, model_version, locators):
    model = ReplayModel(path)
    contents = path.read_bytes()
    lines = iter(contents.decode("utf-8").splitlines())
    header = _read_v4_line(next(lines, ""), 1)
    _require(header["format"] == _FORMAT and model.forced_tool
             and header["forced_tool"] is True and model.version == header["model_version"] == model_version,
             "Expected a matching v4 native tool capture")
    rows = {}
    for number, line in enumerate(lines, 2):
        row = _read_v4_line(line, number)
        messages, tool = row["messages"], row["tool"]
        _require(messages[1]["role"] == "user", "Expected an exact prepared user message")
        prompt = _native_json(messages[1]["content"])
        current, preceding = prompt["current"], prompt["preceding"]
        record_id = current["record_id"]
        if record_id not in locators:
            continue
        _require(record_id not in rows and current["locator"] == locators[record_id]
                 and isinstance(preceding, list), "Reviewed capture record is duplicate or has a different locator")
        digest = _request_digest(model_version, messages, tool)
        reviewed_attempt = model.attempts[digest]
        output = row["output"]
        _require(digest == row["request_sha256"] and reviewed_attempt.output == output
                 and row["error"] is reviewed_attempt.error is None and row["stop"] is reviewed_attempt.stop is None,
                 "Reviewed capture request or response differs")
        tool_name = tool["function"]["name"]
        arguments = _native_json(output)
        _require(tool_name in {TOOL, DOCUMENT_TOOL} and isinstance(arguments, dict)
                 and arguments.keys() == {"candidates"} and isinstance(arguments["candidates"], list),
                 "Reviewed record lacks its native proposal envelope")
        rows[record_id] = (
            {"request_sha256": digest, "output_sha256": sha256(output.encode("utf-8")).hexdigest(),
             "tool_name": tool_name, "current": current, "preceding": preceding, "raw_output": output},
            arguments["candidates"],
        )
    _require(rows.keys() == locators.keys(), "Capture lacks one or more reviewed records")
    return sha256(contents).hexdigest(), rows


def _source_key(evidence):
    return evidence["path"], evidence["artifact_sha256"], evidence["locator"]


def _proposals(candidates, record_prefix, evidence_only):
    proposals = []
    for ordinal, candidate in enumerate(candidates):
        prefix = f"{record_prefix}-P{ordinal + 1}"
        shaped = remove_omitted_slots(candidate, evidence_only)
        units = (shaped,) if evidence_only else candidate_parts(shaped)
        proposals.append({"id": prefix, "ordinal": ordinal, "candidate": candidate,
                          "units": [{"id": f"{prefix}-U{number}", "candidate": unit}
                                    for number, unit in enumerate(units, 1)]})
    return proposals


def _build_case(case, sources, captures):
    case_id = case["id"]
    evidence_by_source = {}
    for item in case["evidence"]:
        evidence_by_source.setdefault(_source_key(item), []).append(item)

    outcomes_by_source = {key: [] for key in evidence_by_source}
    expectations = []
    for number, expected in enumerate(case["expected_proposals"], 1):
        keys = [key for key in evidence_by_source if key[2] == expected["locator"]]
        _require(len(keys) == 1, "Proposal expectation does not match exactly one reviewed record")
        key = keys[0]
        outcomes_by_source[key].append(expected["expected_outcome"])
        expectations.append({**expected, "id": f"{case_id}-E{number}", "record_id": sources[key]["record_id"]})

    records = []
    for number, (key, evidence) in enumerate(evidence_by_source.items(), 1):
        path, digest, locator = key
        source = sources[key]
        record_id = source["record_id"]
        outcomes = outcomes_by_source[key]
        scope = "context_only" if not outcomes else "scored"
        if outcomes == ["absent"] and source.get("unavailable"):
            scope = "missing_payload"
        packet, candidates = captures[record_id]
        record_prefix = f"{case_id}-R{number}"
        records.append({
            "id": record_prefix, "record_id": record_id, "path": path, "sha256": digest, "locator": locator,
            "scope": scope, "evidence": evidence,
            "receipt": {key: source.get(key) for key in ("status", "candidate_count", "error", "unavailable")},
            **packet,
            "proposals": _proposals(candidates, record_prefix, packet["tool_name"] == DOCUMENT_TOOL),
        })
    return {
        **{key: case[key] for key in ("id", "split", "topic", "rationale", "review_required")},
        "records": records, "expected_proposals": expectations,
        "fact_checks": [{**check, "id": f"{case_id}-F{number}"}
                        for number, check in enumerate(case["fact_checks"], 1)],
    }


def prepare_s2_scorecard(capture_path: Path, report: dict, labels_path: Path = _DEFAULT_LABELS) -> dict:
    """Match original labeled source records to the verified capture without adjudicating it."""
    _require(report.get("scenario_ids") == [_SCENARIO] and report.get("dataset_id") == DATASET_ID
             and report.get("config_version") == "grid-v1", "Expected a pinned standalone S2 import report")
    raw_labels = labels_path.read_bytes()
    labels = _native_json(raw_labels)
    cases = [case for case in labels["cases"] if case["scenario"] == _SCENARIO]
    _require(labels["format"] == "ultrahack-reviewed-cases-v1"
             and [case["id"] for case in cases] == [f"S2-{number:02d}" for number in range(1, 9)],
             "Expected the eight reviewed S2 cases in their original order")
    wanted = {_source_key(item) for case in cases for item in case["evidence"]}
    sources = _records_by_source(report, wanted)
    locators = {source["record_id"]: source["locator"] for source in sources.values()}
    capture_sha, captures = _capture_rows(capture_path, report["model_version"], locators)

    return {
        "format": "ultrahack-s2-scorecard-v1", "scenario_id": _SCENARIO,
        **{key: report[key] for key in ("run_id", "projection_id", "model_version", "corpus_revision", "corpus_tree")},
        "fixture_clock": labels["fixture_clock"], "labels_status": labels["status"],
        "labels_sha256": sha256(raw_labels).hexdigest(), "capture_sha256": capture_sha,
        "cases": [_build_case(case, sources, captures) for case in cases],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture", type=Path, required=True)
    parser.add_argument("--run-report", type=Path, required=True)
    parser.add_argument("--labels", type=Path, default=_DEFAULT_LABELS)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        destination = args.output.resolve()
        if DEFAULT_ROOT.name in args.output.absolute().parts or DEFAULT_ROOT.name in destination.parts:
            parser.error("Choose an output outside the original dataset")
        if args.output.is_symlink():
            parser.error("Could not write a new private scorecard")
        report = _native_json(args.run_report.read_bytes())
        packet = prepare_s2_scorecard(args.capture, report, args.labels)
        encoded = (json.dumps(packet, ensure_ascii=True, indent=2, allow_nan=False) + "\n").encode("utf-8")
    except (OSError, ValueError, TypeError, LookupError, AttributeError, RecursionError):
        parser.error("Could not prepare the scorecard from the reviewed labels and verified S2 capture")
    try:
        fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(encoded)
    except OSError:
        parser.error("Could not write a new private scorecard")


if __name__ == "__main__":
    main()
