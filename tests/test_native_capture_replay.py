"""Exercise native tool capture and replay in independent PostgreSQL schemas."""

import json
from copy import deepcopy
from datetime import UTC, datetime
from decimal import Decimal
from hashlib import sha256
from shutil import copyfile

import pytest
from alembic import command
from alembic.config import Config

from backend.app import import_model
from backend.app.import_tool import MODEL, PROVIDER, TOOL
from backend.import_replay import RecordingModel, ReplayModel
from backend.import_dataset import CorpusManifest
from test_conversational_import import DATA, S2, SCENARIOS, _query, _run


def _seed(target):
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text()
    target.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    target.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud", "Brussels-Sud 150 kV"]},
        {"id": "contact:jeroen@example.test", "type": "contact", "aliases": ["Jeroen Pauwels"], "rosters": {S2: {}}},
    ]}).raise_for_status()


def _read_status(target, projection, valid_at, known_at=None):
    return target.get("/api/facts/station:810.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": valid_at,
        "known_at": known_at or datetime.now(UTC).isoformat(),
    }).raise_for_status().json()


def _history(target, projection):
    assert _read_status(target, projection, "2027-02-11T08:40:59Z")["fact"] is None
    assert _read_status(target, projection, "2027-02-11T08:41:00Z", "2000-01-01T00:00:00Z")["fact"] is None
    after = _read_status(target, projection, "2027-02-11T08:41:00Z")
    claim, = after["evidence"]
    assert claim["source_id"] == "jeroen@example.test"
    return ({key: after["fact"][key] for key in ("value", "observed_at", "source_available_at")},
            claim["provenance"]["citation"])


def _source_fixture(tmp_path):
    relative = f"{SCENARIOS[S2]}/teams/General.json"
    dataset = tmp_path / "dataset"
    destination = dataset / relative
    destination.parent.mkdir(parents=True)
    copyfile(DATA / relative, destination)
    digest = sha256(destination.read_bytes()).hexdigest()
    return dataset, CorpusManifest("a" * 40, "b" * 40, {relative: digest}), relative, digest


def _native_provider(monkeypatch, complete):
    routed = {"tag": PROVIDER, "model_id": MODEL, "context_length": 400000,
              "safety_retention": False, "supported_parameters": ["reasoning", "tools", "tool_choice",
                  "max_completion_tokens", "structured_outputs"],
              "pricing": {"prompt": ".00000075", "completion": ".0000045"}}

    def provider(_key, path, _error, payload=None):
        if path == "endpoints/zdr":
            return {"data": [routed]}
        if payload is None:
            return {"data": {"id": MODEL, "architecture": {"input_modalities": ["text"],
                              "output_modalities": ["text"]}, "endpoints": [routed]}}
        assert path == "chat/completions"
        return complete(payload)

    monkeypatch.setattr(import_model, "_request", provider)
    return import_model.OpenRouter("offline-fixture", MODEL, PROVIDER, 4096, forced_tool=True)


def _block_provider(monkeypatch):
    def blocked_provider(*args, **kwargs):
        pytest.fail("saved-response replay attempted a provider request")

    monkeypatch.setattr(import_model, "_request", blocked_provider)


def _restoration_arguments(tool, locator):
    candidates = []
    if locator in ("/messages/27", "/messages/36"):
        items = tool["function"]["parameters"]["properties"]["candidates"]["items"]["anyOf"]
        variant, = [item for item in items if item["properties"]["kind"].get("enum") == ["property"]]
        proposal = dict.fromkeys(variant["required"])
        proposal.update(kind="property", name="operating_status", value="in_service", modality="asserted",
                        line=1, time_text="09u40", subject=("Brussels-Sud" if locator.endswith("27")
                                                           else "Brussels-Sud 150 kV"))
        candidates = [proposal]
    return f' {json.dumps({"candidates": candidates}, ensure_ascii=False)} '


def _tool_completion(tool, arguments):
    return {"model": MODEL, "provider": "Azure", "usage": {"cost": ".00001", "completion_tokens": 30},
            "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{"type": "function",
                "function": {"name": tool["function"]["name"], "arguments": arguments}}]}}]}


def test_native_tool_capture_replays_exact_request_in_clean_postgresql(client, tmp_path, monkeypatch, fresh_client):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    _seed(client)
    dataset, manifest, relative, digest = _source_fixture(tmp_path)
    calls = {}

    def complete(payload):
        locator = json.loads(payload["messages"][1]["content"])["current"]["locator"]
        tool, = payload["tools"]
        assert tool["function"]["name"] == TOOL
        assert payload["provider"]["only"] == [PROVIDER]
        arguments = _restoration_arguments(tool, locator)
        calls[locator] = (deepcopy(payload), arguments)
        return _tool_completion(tool, arguments)

    model = _native_provider(monkeypatch, complete)
    capture = tmp_path / "native-tool-attempts.jsonl"
    with capture.open("x", encoding="utf-8") as stream:
        recorded = _run(client, RecordingModel(model, stream), dataset, (S2,), manifest=manifest)
    assert recorded["status"] == "complete", recorded["error"]
    timeline, citation = _history(client, recorded["projection_id"])
    assert timeline == {"value": "in_service", "observed_at": "2027-02-11T08:40:00Z",
                        "source_available_at": "2027-02-11T08:41:00Z"}
    assert (citation["path"], citation["sha256"], citation["locator"]) == (relative, digest, "/messages/36")

    replay = ReplayModel(capture)
    payload, raw_arguments = calls["/messages/36"]
    messages = payload["messages"]
    tool, = payload["tools"]
    assert replay.attempt(messages, tool=tool).output == raw_arguments
    altered_tool = deepcopy(tool)
    altered_tool["function"]["description"] += " Changed contract."
    altered_messages = deepcopy(messages)
    document = json.loads(messages[1]["content"])
    assert len(document["preceding"]) > 1
    document["preceding"].reverse()
    altered_messages[1]["content"] = json.dumps(document, sort_keys=True, ensure_ascii=False)
    for attempted in (replay.attempt(messages, tool=altered_tool), replay.attempt(altered_messages, tool=tool)):
        assert attempted.output is None and "exact prompt and tool" in attempted.error

    _block_provider(monkeypatch)
    with fresh_client() as clean:
        _seed(clean)
        assert not _query("SELECT id FROM import_extractions")
        fresh = _run(clean, replay, dataset, (S2,), manifest=manifest)
        assert fresh["status"] == "complete" and fresh["spent_usd"] == "0"
        assert fresh["projection_id"] != recorded["projection_id"]
        assert fresh["record_counts"] == recorded["record_counts"]
        assert _history(clean, fresh["projection_id"]) == (timeline, citation)
        repeat = _run(clean, ReplayModel(capture), dataset, (S2,), manifest=manifest)
        assert repeat["status"] == "complete" and repeat["projection_id"] == fresh["projection_id"]
        assert repeat["record_counts"]["reused"] == len(calls)
        assert _query("SELECT count(*) AS n FROM claims") == [{"n": 1}]
        assert _query("SELECT count(*) AS n FROM fact_versions") == [{"n": 1}]
        assert _query("SELECT count(*) AS n FROM import_extractions") == [{"n": len(calls)}]


def test_upgrade_from_deployed_0008_preserves_native_receipts_and_explicit_retraction(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    _seed(client)
    dataset, manifest, _, _ = _source_fixture(tmp_path)
    arguments_by_locator = {}

    def complete(payload):
        locator = json.loads(payload["messages"][1]["content"])["current"]["locator"]
        tool, = payload["tools"]
        arguments = _restoration_arguments(tool, locator)
        arguments_by_locator[locator] = arguments
        return _tool_completion(tool, arguments)

    capture = tmp_path / "pre-upgrade-native-attempts.jsonl"
    with capture.open("x", encoding="utf-8") as stream:
        recorded = _run(client, RecordingModel(_native_provider(monkeypatch, complete), stream), dataset, (S2,),
                        manifest=manifest)
    assert recorded["status"] == "complete"
    projection, valid_at = recorded["projection_id"], "2027-02-11T08:41:00Z"
    before = _read_status(client, projection, valid_at)
    claim_id = before["fact"]["claim_id"]
    result = client.post(f"/api/claims/{claim_id}/retract", json={"reason": "withdrawn by source"})
    assert result.raise_for_status().json()["retracted"]
    assert _read_status(client, projection, valid_at)["fact"] is None

    migrations = Config("alembic.ini")
    # Recreate the deployed schema around API-produced rows that predate 0009.
    command.downgrade(migrations, "0008_import_tool_arguments")
    assert _query("SELECT version_num FROM alembic_version") == [{"version_num": "0008_import_tool_arguments"}]

    def receipt():
        row, = _query("""
            SELECT e.id, e.interpretation_key, e.tool_arguments, e.charged_usd, r.locator
            FROM import_extractions e JOIN import_candidates c ON c.extraction_id = e.id
            JOIN import_records r ON r.id = e.record_id
            WHERE c.claim_id = :claim
        """, claim=claim_id)
        return row

    legacy_receipt = receipt()
    assert legacy_receipt["locator"] == "/messages/36"
    assert json.loads(legacy_receipt["tool_arguments"]) == arguments_by_locator["/messages/36"]
    assert legacy_receipt["charged_usd"] == Decimal(".00001")
    retraction, = _query("SELECT retracted_at, retraction_reason FROM claims WHERE id = :claim", claim=claim_id)
    assert retraction["retracted_at"] and retraction["retraction_reason"] == "withdrawn by source"

    command.upgrade(migrations, "head")
    assert receipt() == legacy_receipt
    assert _query("""
        SELECT retracted_at, retraction_reason, retracted_by_replay FROM claims WHERE id = :claim
    """, claim=claim_id) == [{**retraction, "retracted_by_replay": False}]

    _block_provider(monkeypatch)
    replayed = _run(client, ReplayModel(capture), dataset, (S2,), manifest=manifest)
    assert replayed["status"] == "complete" and replayed["projection_id"] == projection
    assert replayed["record_counts"]["reused"] == len(arguments_by_locator)
    assert replayed["spent_usd"] == "0"
    assert _query("SELECT count(*) AS n FROM claims") == [{"n": 1}]
    assert _query("SELECT count(*) AS n FROM fact_versions") == [{"n": 1}]
    assert _query("SELECT count(*) AS n FROM import_extractions") == [{"n": len(arguments_by_locator)}]
    assert _read_status(client, projection, valid_at)["fact"] is None
    assert _read_status(client, projection, valid_at, before["knowledge_time"])["fact"] == before["fact"]


@pytest.mark.parametrize(("stop", "reason"), [
    pytest.param("budget_stop", "next call maximum exceeds remaining budget", id="budget-stop"),
    pytest.param(None, "OpenRouter completion failed.", id="provider-failure"),
    pytest.param("unconfirmed_tool_charge", "OpenRouter did not report an accountable completion charge.",
                 id="unconfirmed-charge"),
])
def test_failed_native_tool_attempt_replays_in_clean_postgresql(client, tmp_path, monkeypatch, fresh_client,
                                                              stop, reason):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    _seed(client)
    dataset, manifest, _, _ = _source_fixture(tmp_path)
    dispatched = []

    def complete(payload):
        dispatched.append(json.loads(payload["messages"][1]["content"])["current"]["locator"])
        if stop == "unconfirmed_tool_charge":
            return {"model": MODEL, "provider": "Azure"}
        usage = {"cost": ".00001", "completion_tokens": 30}
        if len(dispatched) == 1:
            return {"model": MODEL, "provider": "Azure", "usage": usage, "choices": [{"finish_reason": "length"}]}
        tool, = payload["tools"]
        return _tool_completion(tool, '{"candidates":[]}')

    model = _native_provider(monkeypatch, complete)
    budget = Decimal(".00001") if stop == "budget_stop" else Decimal("100")
    capture = tmp_path / "failed-native-attempts.jsonl"
    with capture.open("x", encoding="utf-8") as stream:
        recorded = _run(client, RecordingModel(model, stream), dataset, (S2,), manifest=manifest, budget=budget)

    assert recorded["status"] == "incomplete" and recorded["error"] == stop
    lines = capture.read_text(encoding="utf-8").splitlines()
    first_attempt, *later_attempts = map(json.loads, lines[1:])
    assert (first_attempt["error"], first_attempt["stop"], first_attempt["output"]) == (reason, stop, None)
    if stop is not None:
        assert not later_attempts
        assert len(dispatched) == (0 if stop == "budget_stop" else 1)
        assert recorded["record_counts"]["unattempted"] > 0
    else:
        assert later_attempts and len(dispatched) == 1 + len(later_attempts)
        assert recorded["record_counts"]["failed"] == 1
        assert recorded["record_counts"]["zero_claims"] == len(later_attempts)

    def failed_receipts():
        return _query("""
            SELECT record_id, context_ids, error, tool_arguments
            FROM import_extractions WHERE status = 'failed'
        """)

    original_failed = failed_receipts()
    assert len(original_failed) == 1 and original_failed[0]["error"] == reason
    assert original_failed[0]["tool_arguments"] is None
    _block_provider(monkeypatch)
    with fresh_client() as clean:
        _seed(clean)
        assert not _query("SELECT id FROM import_extractions")
        replayed = _run(clean, ReplayModel(capture), dataset, (S2,), manifest=manifest)
        assert replayed["projection_id"] != recorded["projection_id"]
        for field in ("status", "error", "source_counts", "record_counts", "files"):
            assert replayed[field] == recorded[field]
        assert replayed["spent_usd"] == replayed["unconfirmed_usd"] == "0"
        assert failed_receipts() == original_failed
        assert not _query("SELECT 1 FROM import_candidates")
        assert not _query("SELECT 1 FROM claims")
        assert not _query("SELECT 1 FROM fact_versions")
