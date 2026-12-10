"""Summarize a completed, source-reviewed S2 scorecard without reading a provider."""

import argparse
from hashlib import sha256
import json
from pathlib import Path

from .import_replay import _read_v4_line


_LABELS = Path(__file__).resolve().parents[1] / "tests" / "reviewed-extraction-cases.json"
_SPLITS = ("iteration", "held_out")
_REVIEW_FORMAT = "ultrahack-s2-adjudication-v1"
_OTHER_VERDICTS = {"wrong", "unsupported", "duplicate", "out_of_scope"}


def _require(condition, error):
    if not condition:
        raise ValueError(error)


def _verify_scope(packet, labels):
    originals = [case for case in labels["cases"] if case["scenario"] == "SYN-2027-S2"]
    submitted = packet["cases"]
    _require(len(submitted) == len(originals) == 8, "S2 scorecard must include all eight cases")
    for case, original in zip(submitted, originals, strict=True):
        _require((case["id"], case["split"]) == (original["id"], original["split"]),
                 "S2 case or split differs from the reviewed labels")
        records = {record["record_id"]: record for record in case["records"]}
        actual_sources = sorted((r["path"], r["sha256"], r["locator"]) for r in records.values())
        expected_sources = sorted({(e["path"], e["artifact_sha256"], e["locator"]) for e in original["evidence"]})
        _require(actual_sources == expected_sources and len(records) == len(case["records"]),
                 "S2 source membership differs from the reviewed labels")
        _require([{k: v for k, v in row.items() if k != "id"} for row in case["fact_checks"]]
                 == original["fact_checks"], "S2 fact checkpoints differ from the reviewed labels")
        _require([{k: v for k, v in row.items() if k not in {"id", "record_id"}}
                  for row in case["expected_proposals"]] == original["expected_proposals"],
                 "S2 proposal expectations differ from the reviewed labels")
        for expectation in case["expected_proposals"]:
            record = records[expectation["record_id"]]
            expected_scope = "missing_payload" if expectation["expected_outcome"] == "absent" else "scored"
            _require(record["locator"] == expectation["locator"] and record["scope"] == expected_scope,
                     "S2 proposal expectation points to a different source")
        adjudicated = {row["record_id"] for row in case["expected_proposals"]}
        _require(all(record["scope"] == "context_only" for key, record in records.items() if key not in adjudicated),
                 "Context-only source is included in the scoring scope")


def _layout(packet):
    _require(packet.get("format") == "ultrahack-s2-scorecard-v1", "Unexpected S2 scoring packet")
    units, expected, absences, facts = {}, {}, {}, {}
    objects = dict.fromkeys(_SPLITS, 0)
    for case in packet["cases"]:
        split = case["split"]
        for record in case["records"]:
            if record["scope"] == "context_only":
                continue
            objects[split] += len(record["proposals"])
            for proposal in record["proposals"]:
                for unit in proposal["units"]:
                    _require(unit["id"] not in units, "Duplicate proposal unit ID")
                    units[unit["id"]] = (split, case["id"], record["record_id"])
        for expectation in case["expected_proposals"]:
            destination = absences if expectation["expected_outcome"] == "absent" else expected
            _require(expectation["id"] not in destination, "Duplicate expectation ID")
            destination[expectation["id"]] = (split, case["id"], expectation["record_id"])
        for check in case["fact_checks"]:
            _require(check["id"] not in facts, "Duplicate fact check ID")
            facts[check["id"]] = split
    return units, expected, absences, facts, objects


def _identity(packet):
    canonical = json.dumps(packet, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")
    return {"run_id": packet["run_id"], "projection_id": packet["projection_id"],
            "capture_sha256": packet["capture_sha256"], "scorecard_sha256": sha256(canonical).hexdigest()}


def review_template(packet):
    units, _, absences, facts, _ = _layout(packet)
    return {
        "format": _REVIEW_FORMAT, **_identity(packet),
        "units": {key: {"verdict": None, "expectation_id": None, "reason": ""} for key in units},
        "absences": {key: {"verdict": None, "unit_ids": [], "reason": ""} for key in absences},
        "facts": {key: {"verdict": None, "reason": ""} for key in facts},
    }


def _verified_rows(review, field, expected_keys):
    rows = review.get(field)
    _require(isinstance(rows, dict) and rows.keys() == expected_keys, f"Incomplete {field} review")
    for row in rows.values():
        _require(isinstance(row, dict) and isinstance(row.get("reason"), str) and row["reason"].strip(),
                 f"Every {field} decision needs a reason")
    return rows


def score(packet, review):
    """Count complete manual adjudications separately for each split."""
    units, expected, absences, facts, objects = _layout(packet)
    _require(review.get("format") == _REVIEW_FORMAT and all(review.get(k) == v for k, v in _identity(packet).items()),
             "The adjudication belongs to a different capture or projection")
    proposals = _verified_rows(review, "units", units.keys())
    absent_checks = _verified_rows(review, "absences", absences.keys())
    fact_checks = _verified_rows(review, "facts", facts.keys())

    result = {}
    for split in _SPLITS:
        result[split] = {
            "raw_proposal_objects_in_reviewed_records": objects[split],
            "matched": 0, "wrong": 0, "unsupported": 0, "duplicate": 0, "out_of_scope": 0,
            "absence_pass": 0, "absence_fail": 0, "fact_pass": 0, "fact_fail": 0,
        }
    matched = set()
    for key, row in proposals.items():
        verdict, target = row.get("verdict"), row.get("expectation_id")
        _require(isinstance(verdict, str), "A proposal decision is unresolved")
        if verdict == "matched":
            _require(isinstance(target, str) and expected.get(target) == units[key] and target not in matched,
                     "Matches must be unique and use the exact case and record")
            matched.add(target)
        else:
            _require(verdict in _OTHER_VERDICTS and target is None, "Invalid proposal decision")
        result[units[key][0]][verdict] += 1

    for key, row in absent_checks.items():
        relevant = sorted(unit_id for unit_id, origin in units.items()
                          if origin == absences[key] and proposals[unit_id]["verdict"] in
                          {"wrong", "unsupported", "duplicate"})
        cited = row.get("unit_ids")
        _require(isinstance(cited, list) and all(isinstance(item, str) for item in cited)
                 and sorted(cited) == relevant, "Absence review must cite all in-scope proposal failures")
        verdict = "fail" if relevant else "pass"
        _require(row.get("verdict") == verdict, "Absence verdict contradicts the proposal review")
        result[absences[key][0]][f"absence_{verdict}"] += 1
    for key, row in fact_checks.items():
        verdict = row.get("verdict")
        _require(verdict in ("pass", "fail"), "A fact decision is unresolved")
        result[facts[key]][f"fact_{verdict}"] += 1

    for split, counts in result.items():
        positive = sum(row[0] == split for row in expected.values())
        counts["missed"] = positive - counts["matched"]
        counts["precision"] = {"numerator": counts["matched"],
                               "denominator": sum(counts[k] for k in ("matched", "wrong", "unsupported", "duplicate"))}
        counts["recall"] = {"numerator": counts["matched"], "denominator": positive}
    return {**_identity(packet), "splits": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scorecard", type=Path)
    parser.add_argument("--review", type=Path)
    args = parser.parse_args()
    try:
        # Keep raw source and reviewer notes out of diagnostics and printed summaries.
        packet = _read_v4_line(args.scorecard.read_text(encoding="utf-8"), 1)
        _verify_scope(packet, json.loads(_LABELS.read_text(encoding="utf-8")))
        if args.review:
            review = _read_v4_line(args.review.read_text(encoding="utf-8"), 1)
            result = score(packet, review)
        else:
            result = review_template(packet)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError):
        parser.error("Invalid scorecard or incomplete adjudication")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
