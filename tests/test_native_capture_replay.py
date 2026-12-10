"""Exercise native tool capture and replay in independent PostgreSQL schemas."""

import json
from copy import deepcopy
from datetime import UTC, datetime
from hashlib import sha256
from shutil import copyfile

import pytest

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


def _history(target, projection):
    route = "/api/facts/station:810.operating_status"
    base = {"scenario_id": S2, "projection_id": projection, "known_at": datetime.now(UTC).isoformat()}

    def read(valid_at, **overrides):
        return target.get(route, params={**base, "valid_at": valid_at, **overrides}).raise_for_status().json()

    assert read("2027-02-11T08:40:59Z")["fact"] is None
    assert read("2027-02-11T08:41:00Z", known_at="2000-01-01T00:00:00Z")["fact"] is None
    after = read("2027-02-11T08:41:00Z")
    claim, = after["evidence"]
    assert claim["source_id"] == "jeroen@example.test"
    return ({key: after["fact"][key] for key in ("value", "observed_at", "source_available_at")},
            claim["provenance"]["citation"])


def test_native_tool_capture_replays_exact_request_in_clean_postgresql(client, tmp_path, monkeypatch, fresh_client):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    _seed(client)
    relative = f"{SCENARIOS[S2]}/teams/General.json"
    dataset = tmp_path / "dataset"
    destination = dataset / relative
    destination.parent.mkdir(parents=True)
    copyfile(DATA / relative, destination)
    digest = sha256(destination.read_bytes()).hexdigest()
    manifest = CorpusManifest("a" * 40, "b" * 40, {relative: digest})
    routed = {"tag": PROVIDER, "model_id": MODEL, "context_length": 400000,
              "safety_retention": False, "supported_parameters": ["reasoning", "tools", "tool_choice",
                  "max_completion_tokens", "structured_outputs"],
              "pricing": {"prompt": ".00000075", "completion": ".0000045"}}
    calls = {}

    def provider(_key, path, _error, payload=None):
        if path == "endpoints/zdr":
            return {"data": [routed]}
        if payload is None:
            return {"data": {"id": MODEL, "architecture": {"input_modalities": ["text"],
                              "output_modalities": ["text"]}, "endpoints": [routed]}}
        assert path == "chat/completions"
        locator = json.loads(payload["messages"][1]["content"])["current"]["locator"]
        tool, = payload["tools"]
        assert tool["function"]["name"] == TOOL
        assert payload["provider"]["only"] == [PROVIDER]
        candidates = []
        if locator in ("/messages/27", "/messages/36"):
            items = tool["function"]["parameters"]["properties"]["candidates"]["items"]["anyOf"]
            variant, = [item for item in items if item["properties"]["kind"].get("enum") == ["property"]]
            proposal = dict.fromkeys(variant["required"])
            proposal.update(kind="property", name="operating_status", value="in_service", modality="asserted",
                            line=1, time_text="09u40", subject=("Brussels-Sud" if locator.endswith("27")
                                                               else "Brussels-Sud 150 kV"))
            candidates = [proposal]
        arguments = f' {json.dumps({"candidates": candidates}, ensure_ascii=False)} '
        calls[locator] = (deepcopy(payload), arguments)
        return {"model": MODEL, "provider": "Azure", "usage": {"cost": ".00001", "completion_tokens": 30},
                "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{"type": "function",
                    "function": {"name": TOOL, "arguments": arguments}}]}}]}

    monkeypatch.setattr(import_model, "_request", provider)
    model = import_model.OpenRouter("offline-fixture", MODEL, PROVIDER, 4096, forced_tool=True)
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

    def blocked_provider(*args, **kwargs):
        pytest.fail("saved-response replay attempted a provider request")

    monkeypatch.setattr(import_model, "_request", blocked_provider)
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
