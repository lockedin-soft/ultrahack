"""Rehearse the full S2 capture and reconciliation with no provider access."""

import json
import os
import subprocess
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import pytest

from backend.app import import_evidence
from backend.import_dataset import parse_dataset_source
from backend.import_replay import RecordingModel, ReplayModel
from backend.reconcile_import_replay import reconcile_s2_replay
from test_conversational_import import DATA, S2, SCENARIOS, _query, _run
from test_native_capture_replay import _block_provider, _read_status, _restoration_arguments
from test_offline_corpus import EmptyToolProvider, _manifest


class RehearsalProvider(EmptyToolProvider):
    """Emit the two Brussels-Sud controls and one intentional rejection."""

    def __init__(self):
        super().__init__()
        path = DATA / SCENARIOS[S2] / "teams/General.json"
        records = parse_dataset_source(DATA, path, "teams", path.read_bytes())
        self.target_bodies = {record.locator: record.body for record in records
                              if record.locator in {"/messages/5", "/messages/27", "/messages/36"}}

    def complete(self, messages, *, tool=None):
        output, charge = super().complete(messages, tool=tool)
        current = json.loads(messages[1]["content"])["current"]
        locator = current["locator"]
        if self.target_bodies.get(locator) != current.get("body") or locator not in self.target_bodies:
            return output, charge
        if locator == "/messages/5":
            return json.dumps({"candidates": [{
                "kind": "property", "subject": "Brussels-Sud", "name": "operating_status",
                "modality": "asserted", "value": "in_service", "line": 999999,
            }]}), charge
        return _restoration_arguments(tool, locator), charge


def _snapshot(run_id):
    return _query("""
        SELECT r.path, r.sha256, r.locator, e.status, e.error, e.context_ids, e.tool_arguments,
               e.response_output, c.ordinal, c.interpretation, c.rejection,
               k.value_json, k.source_id, k.source_available_at,
               f.fact_key, f.valid_from, f.recorded_at
        FROM import_extractions e
        JOIN import_records r ON r.id = e.record_id
        LEFT JOIN import_candidates c ON c.extraction_id = e.id
        LEFT JOIN claims k ON k.id = c.claim_id
        LEFT JOIN fact_versions f ON f.claim_id = k.id
        WHERE e.run_id = :run
        ORDER BY r.path, r.locator, c.ordinal
    """, run=run_id)


def _history(client, projection):
    assert _read_status(client, projection, "2027-02-11T08:40:59Z")["fact"] is None
    assert _read_status(client, projection, "2027-02-11T08:41:00Z", "2027-02-28T23:59:59Z")["fact"] is None
    found = _read_status(client, projection, "2027-02-11T08:41:00Z", "2027-03-01T00:01:00Z")
    fact = found["fact"]
    supporting, = found["evidence"]
    assert supporting["id"] == fact["claim_id"]
    assert (fact["value"], fact["observed_at"], fact["source_available_at"]) == (
        "in_service", "2027-02-11T08:40:00Z", "2027-02-11T08:41:00Z",
    )
    cite = supporting["provenance"]["citation"]
    assert cite["locator"] == "/messages/36"
    return fact["value"], cite, supporting["source_id"]


@pytest.mark.skipif(not os.environ.get("ULTRAHACK_S2_REHEARSAL"), reason="opt-in full S2 capture and replay")
def test_full_s2_capture_and_clean_replay(client, fresh_client, monkeypatch):
    _block_provider(monkeypatch)
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    monkeypatch.setattr(import_evidence, "utc_now", lambda: datetime.fromisoformat("2027-03-01T00:00:00Z"))

    def save(name, report):
        with (artifacts / f"{name}.json").open("x", encoding="utf-8") as out:
            json.dump(report, out, ensure_ascii=False, indent=2)
            out.write("\n")

    def seed():
        subprocess.run([sys.executable, "-m", "backend.grid_dataset"], check=True, capture_output=True)

    def run(target, model):
        return _run(target, model, DATA, (S2,), manifest=manifest, budget=Decimal("1"))

    manifest = _manifest()
    baseline = Path(os.environ["ULTRAHACK_OFFLINE_REPORT"])
    artifacts = Path(os.environ["ULTRAHACK_S2_REHEARSAL"]).resolve()
    assert DATA.name not in artifacts.parts, "write rehearsal outputs outside the original dataset"
    artifacts.mkdir(mode=0o700, parents=True, exist_ok=True)
    capture = artifacts / "s2-rehearsal.jsonl"
    provider = RehearsalProvider()

    seed()
    with capture.open("x", encoding="utf-8") as stream:
        recorded = run(client, RecordingModel(provider, stream))
    save("capture-report", recorded)
    assert provider.calls == 543
    assert recorded["record_counts"]["rejected_candidates"] == 1
    assert recorded["status"] == "incomplete" and recorded["error"] is None
    historical = _history(client, recorded["projection_id"])
    persisted = _snapshot(recorded["run_id"])
    assert len({(row["path"], row["locator"]) for row in persisted}) == 543

    with fresh_client() as clean:
        seed()
        replayed = run(clean, ReplayModel(capture))
        save("replay-report", replayed)
        assert _history(clean, replayed["projection_id"]) == historical
        assert _snapshot(replayed["run_id"]) == persisted
        assert Decimal(replayed["spent_usd"]) == Decimal(replayed["unconfirmed_usd"]) == 0

        def ids():
            return (_query("SELECT id FROM claims ORDER BY id"), _query("SELECT id FROM fact_versions ORDER BY id"))

        before = ids()
        assert tuple(map(len, before)) == (1, 1)
        repeated = run(clean, ReplayModel(capture))
        save("repeat-report", repeated)
        assert repeated["projection_id"] == replayed["projection_id"]
        assert repeated["record_counts"]["reused"] == 543
        assert ids() == before

    summary = reconcile_s2_replay(
        manifest, recorded, replayed, capture, baseline_report=json.loads(baseline.read_text(encoding="utf-8")),
        expected_model_version=provider.version, approved_budget_usd="1",
    )
    assert summary["eligible_count"] == 543
    save("reconciliation", summary)
