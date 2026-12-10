"""Receipt coverage and raw-attempt reconciliation for pinned S2."""

from collections import Counter
import copy
from decimal import Decimal
import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from backend.import_conversations import _SOURCE_REASONS
from backend.import_replay import ExtractionAttempt, RecordingModel
from backend.reconcile_import_replay import reconcile_s2_replay
from test_offline_corpus import _manifest


@pytest.fixture
def artifacts(tmp_path):
    manifest = _manifest()
    scenario = "SYN-2027-S2"
    model = SimpleNamespace(version="deterministic-s2", forced_tool=True)
    capture = tmp_path / "capture.jsonl"
    counts, records, files = Counter(), [], []
    for path, digest in manifest.selected([scenario]).items():
        if path.endswith(("README.md", ".DS_Store")):
            disposition = "excluded"
        elif path.startswith("grid/") or path.endswith("roster_crisis_contacts.csv"):
            disposition = "reference"
        else:
            disposition = "parsed"
        entry = {"path": path, "sha256": digest, "expected_sha256": digest, "scenario_id": scenario,
                 "status": disposition, "error": _SOURCE_REASONS.get(disposition), "records": []}
        counts[disposition] += 1
        files.append(entry)
        if disposition == "parsed":
            locator = "mime:1" if path.endswith("0932_EXERCISE_Press_release_09_30_restoration.eml") else "source"
            record = {"record_id": f"{len(records) + 1:064x}", "locator": locator,
                      "status": "zero_claims", "candidate_count": 0}
            if locator == "mime:1":
                record["unavailable"] = [{"kind": "inline_translation", "reference": "NL/FR",
                                          "evidence": "NL/FR attached in mail body below",
                                          "reason": "not_in_message_body"}]
            entry["records"].append(record)
            records.append(record)

    entry = next(entry for entry in files if entry["status"] == "parsed")
    for number in range(len(records) + 1, 554):
        record = {"record_id": f"{number:064x}", "locator": str(number), "status": "zero_claims", "candidate_count": 0}
        entry["records"].append(record)
        records.append(record)
    for record in records[-10:]:
        record["status"] = "non_claim"
        del record["candidate_count"]
    records[-11].update(status="rejected_candidates", candidate_count=1, error="1 candidate(s) rejected")
    records[-12].update(status="accepted", candidate_count=1)
    charge = Decimal("0.001375")
    tool = {"type": "function", "function": {"name": "propose_evidence", "parameters": {}}}
    with capture.open("w", encoding="utf-8") as stream:
        writer = RecordingModel(model, stream)
        for record in records:
            if record["status"] == "non_claim":
                continue
            current = {key: record[key] for key in ("record_id", "locator")}
            messages = [{"role": "system", "content": "deterministic private fixture"},
                        {"role": "user", "content": json.dumps({"current": current})}]
            output = json.dumps({"candidates": [{}] if record["candidate_count"] else []})
            writer.record_attempt(messages, ExtractionAttempt(output=output, bound=charge, charge=charge), tool=tool)
    live = {"dataset_id": "elia-exercise", "scenario_ids": [scenario], "config_version": "grid-v1",
            "model_version": model.version, "corpus_revision": manifest.revision, "corpus_tree": manifest.tree,
            "run_id": str(uuid4()), "projection_id": str(uuid4()), "status": "incomplete", "error": None,
            "budget_usd": "10", "spent_usd": str(charge * 543), "unconfirmed_usd": "0", "unavailable_count": 1,
            "source_counts": {"unprocessed": 0, **counts},
            "record_counts": dict(Counter(record["status"] for record in records)), "files": files}
    replay = copy.deepcopy(live)
    replay.update(run_id=str(uuid4()), projection_id=str(uuid4()), spent_usd="0")
    return manifest, live, replay, capture


def _offline_baseline(manifest, live):
    baseline = copy.deepcopy(live)
    baseline.update(status="complete", spent_usd="0", scenario_ids=["SYN-2027-S1", "SYN-2027-S2", "SYN-2027-S3"])
    selected = manifest.selected(["SYN-2027-S2"])
    baseline["files"].extend({"path": path, "sha256": digest} for path, digest in manifest.digests.items()
                             if path not in selected)
    for entry in baseline["files"]:
        for record in entry.get("records", []):
            if record["status"] == "rejected_candidates":
                record.update(status="zero_claims", error=None, candidate_count=0)
    return baseline


def test_reconciles_every_s2_receipt_without_counting_a_rejection_as_empty(artifacts):
    manifest, live, _, _ = artifacts
    result = reconcile_s2_replay(*artifacts, baseline_report=_offline_baseline(manifest, live),
                                 expected_model_version=live["model_version"], approved_budget_usd="10")
    assert result == {"scenario_id": "SYN-2027-S2", "file_count": 113, "readable_count": 553,
                      "eligible_count": 543, "non_claim_count": 10, "unavailable_count": 1,
                      "record_counts": {"zero_claims": 541, "accepted": 1, "rejected_candidates": 1,
                                        "non_claim": 10},
                      "spent_usd": "0.746625", "replay_spent_usd": "0"}


@pytest.mark.parametrize(("damage", "reason"), [
    ("digest", "file digest mismatch"),
    ("candidate", "receipts differ"),
    ("unavailable", "unavailable or unsupported"),
    ("reuse", "fresh terminal"),
    ("same_projection", "original run or projection"),
    ("provider_failure", "fresh terminal"),
    ("replay_spend", "reported provider spend"),
    ("mismatched_spend", "Capture charges differ"),
    ("unconfirmed", "unconfirmed or outside"),
])
def test_rejects_non_equivalent_report(artifacts, damage, reason):
    _, live, replay, _ = artifacts
    record = next(record for file in replay["files"] for record in file["records"]
                  if record["status"] == "rejected_candidates")
    if damage == "digest":
        replay["files"][0]["sha256"] = "0" * 64
    elif damage == "candidate":
        record["candidate_count"] += 1
    elif damage == "unavailable":
        next(row for file in replay["files"] for row in file["records"] if row.get("unavailable")).pop("unavailable")
    elif damage in {"reuse", "provider_failure"}:
        record["status"] = "reused" if damage == "reuse" else "failed"
    elif damage == "same_projection":
        replay["projection_id"] = live["projection_id"]
    elif damage == "replay_spend":
        replay["spent_usd"] = "0.01"
    elif damage == "mismatched_spend":
        live["spent_usd"] = "0.71"
    else:
        live["unconfirmed_usd"] = "0.01"
    with pytest.raises(ValueError, match=reason):
        reconcile_s2_replay(*artifacts)


@pytest.mark.parametrize("damage", ["missing", "duplicate", "changed_request", "failed_attempt", "malformed_output",
                                   "bare_array", "duplicate_json", "nonfinite_json"])
def test_rejects_invalid_or_incomplete_capture_without_printing_source(artifacts, damage):
    capture = artifacts[-1]
    lines = capture.read_text(encoding="utf-8").splitlines()
    if damage == "missing":
        lines.pop()
    elif damage == "duplicate":
        lines.append(lines[-1])
    else:
        row = json.loads(lines[-1])
        if damage == "changed_request":
            row["messages"][0]["content"] = "private source quote"
        elif damage == "failed_attempt":
            row.update(output=None, error="private source quote")
        else:
            row["output"] = {"malformed_output": "private source quote", "bare_array": "[]",
                             "duplicate_json": '{"candidates": [], "candidates": []}',
                             "nonfinite_json": '{"candidates": [NaN]}'}[damage]
        lines[-1] = json.dumps(row)
    capture.write_text("\n".join(lines) + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="^Invalid or incomplete S2 request capture$"):
        reconcile_s2_replay(*artifacts)


def test_rejects_matching_reports_with_different_offline_membership(artifacts):
    manifest, live, replay, _ = artifacts
    baseline = _offline_baseline(manifest, live)
    first = next(record for entry in baseline["files"] for record in entry.get("records", []))
    first["locator"] = "different but well-formed locator"
    with pytest.raises(ValueError, match="S2 records differ from the offline baseline"):
        reconcile_s2_replay(manifest, live, replay, artifacts[-1], baseline_report=baseline)


def test_checks_caller_supplied_approval_against_report_metadata(artifacts):
    with pytest.raises(ValueError, match="model or route differs from the approved version"):
        reconcile_s2_replay(*artifacts, expected_model_version="an-other-model")
    with pytest.raises(ValueError, match="spend ceiling differs from the approved budget"):
        reconcile_s2_replay(*artifacts, approved_budget_usd=Decimal("3"))
