"""Exercise the complete pinned corpus without calling a model provider."""

import json
import os
import subprocess
import sys
from collections import Counter
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

from sqlalchemy import text

from backend.app import import_model, main
from backend.app.import_tool import DOCUMENT_TOOL, FULL_MODEL, PROVIDER, TOOL
from backend.import_conversations import run_import
from backend.import_dataset import DATASET_ID, DEFAULT_ROOT, SCENARIOS, CorpusManifest


# LOCK-30 names the commit and tree. The digest additionally pins the sorted
# path-to-SHA-256 map read from the supplied original archive, including OS files.
_CORPUS_REVISION = "5f3a067cd4233507314f5909f539fea288f8a11b"
_CORPUS_TREE = "653f0d129cd8ad86abb5ed47318ce78cf080a211"
_INVENTORY_SHA256 = "94ef0568d96185e919e83a71a6342ca207aae921119dee59a82d6c8b766311f8"
_EXPECTED = {
    "SYN-2027-S1": ({"parsed": 103, "reference": 5, "excluded": 4}, 569, 561, 2),
    "SYN-2027-S2": ({"parsed": 105, "reference": 1, "excluded": 1}, 553, 543, 1),
    "SYN-2027-S3": ({"parsed": 88, "reference": 1, "excluded": 1}, 527, 513, 2),
}


def _manifest() -> CorpusManifest:
    paths = sorted(DEFAULT_ROOT.rglob("*"))
    assert not any(path.is_symlink() for path in paths)
    files = {path.relative_to(DEFAULT_ROOT).as_posix(): sha256(path.read_bytes()).hexdigest()
             for path in paths if path.is_file()}
    inventory = json.dumps(files, sort_keys=True, separators=(",", ":")).encode("ascii")
    assert len(files) == 309
    assert sha256(inventory).hexdigest() == _INVENTORY_SHA256, "working corpus differs from the original archive"
    return CorpusManifest(_CORPUS_REVISION, _CORPUS_TREE, files)


class EmptyToolProvider(import_model.OpenRouter):
    def __init__(self):
        super().__init__("offline-fixture", FULL_MODEL, PROVIDER, 4096, forced_tool=True)
        self.calls = 0

    @property
    def version(self):
        return f"{super().version}:offline-inventory"

    def estimate(self, messages, *, tool=None):
        assert tool is not None
        return Decimal(0)

    def complete(self, messages, *, tool=None):
        assert tool["function"]["name"] in {TOOL, DOCUMENT_TOOL}
        assert messages
        self.calls += 1
        return '{"candidates":[]}', Decimal(0)


def test_full_corpus_offline_accounting(client, monkeypatch):
    def no_provider_network(*args, **kwargs):
        raise AssertionError("the offline corpus test attempted a provider request")

    monkeypatch.setattr(import_model, "_request", no_provider_network)
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "offline-fixture")
    client.get("/readyz").raise_for_status()
    root = DEFAULT_ROOT.parents[1]
    subprocess.run([sys.executable, "-m", "backend.grid_dataset"], cwd=root, check=True, capture_output=True)
    manifest = _manifest()
    expected_paths = manifest.digests.keys()
    model = EmptyToolProvider()

    def api(method, path, **kwargs):
        response = client.request(method, path, headers={"Authorization": "Bearer offline-fixture"}, **kwargs)
        response.raise_for_status()
        return response.json()

    def run():
        return run_import(api, model, DEFAULT_ROOT, DATASET_ID, SCENARIOS, "grid-v1", manifest=manifest)

    report = run()
    if report_location := os.environ.get("ULTRAHACK_OFFLINE_REPORT"):
        report_path = Path(report_location).resolve()
        assert DEFAULT_ROOT.name not in report_path.parts, "write audit reports outside the original dataset"
        with report_path.open("x", encoding="utf-8") as handle:
            json.dump(report, handle, ensure_ascii=False, indent=2)
            handle.write("\n")

    files = {item["path"]: item for item in report["files"]}
    assert len(report["files"]) == len(files) == len(expected_paths)
    assert files.keys() == expected_paths
    assert report["status"] == "complete", report["error"]
    assert report["source_counts"] == {"parsed": 296, "reference": 7, "excluded": 6, "unprocessed": 0}
    assert report["unavailable_count"] == 5
    assert Decimal(report["spent_usd"]) == Decimal(report["unconfirmed_usd"]) == 0

    expected_receipts = set()
    for scenario_id, (dispositions, readable, eligible, unavailable) in _EXPECTED.items():
        scenario_files = [item for item in files.values() if item["scenario_id"] == scenario_id]
        records = [record for item in scenario_files for record in item["records"]]
        assert Counter(item["status"] for item in scenario_files) == dispositions
        assert len(records) == readable
        assert sum(len(record.get("unavailable", [])) for record in records) == unavailable
        for record in records:
            assert record["status"] in {"non_claim", "accepted", "zero_claims"}
        terminal = [record["record_id"] for record in records if record["status"] != "non_claim"]
        assert len(terminal) == eligible
        expected_receipts.update(terminal)

    assert model.calls == len(expected_receipts) == 1617
    with main.database().connect() as conn:
        persisted_files = conn.execute(text("""
            SELECT path, scenario_id, sha256, status, record_count, record_ids, unavailable
            FROM import_run_sources WHERE run_id = :run_id
        """), {"run_id": report["run_id"]}).mappings().all()
        persisted_receipts = conn.execute(text("""
            SELECT record_id, status FROM import_extractions WHERE run_id = :run_id
        """), {"run_id": report["run_id"]}).mappings().all()
        assert conn.scalar(text("SELECT count(*) FROM fact_versions WHERE projection_id = :projection_id"),
                           {"projection_id": report["projection_id"]}) == 0
    assert len(persisted_files) == 309
    for row in persisted_files:
        item = files[row["path"]]
        records = item["records"]
        assert (row["scenario_id"], row["sha256"], row["status"], row["record_count"]) == (
            item["scenario_id"], manifest.digests[row["path"]], item["status"], len(records),
        )
        assert row["record_ids"] == [record["record_id"] for record in records]
        assert row["unavailable"] == [{"locator": record["locator"], "payload": payload}
                                      for record in records for payload in record.get("unavailable", [])]
    assert len(persisted_receipts) == len(expected_receipts)
    assert {row["record_id"] for row in persisted_receipts if row["status"] == "accepted"} == expected_receipts
