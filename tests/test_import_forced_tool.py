import json
from decimal import Decimal
from uuid import uuid4

import pytest

from backend.app import import_model
from backend.app.import_tool import DOCUMENT_TOOL, MODEL, PROVIDER, definition
from test_conversational_import import AUTH, DATASET_ID, S1, SCENARIOS, _query, dataset


def test_forced_provider_uses_native_arguments_without_reencoding(monkeypatch):
    arguments = '{"candidates":[{"line":1,"line":2}]}'
    calls = []
    route = {"tag": PROVIDER, "model_id": MODEL, "context_length": 400000,
             "safety_retention": False, "supported_parameters": ["reasoning", "tools", "tool_choice",
                 "max_completion_tokens", "structured_outputs"],
             "pricing": {"prompt": ".00000075", "completion": ".0000045"}}

    def gateway(_key, path, _error, payload=None):
        if path == "endpoints/zdr":
            return {"data": [route]}
        if payload is None:
            return {"data": {"id": MODEL, "architecture": {"input_modalities": ["text"],
                              "output_modalities": ["text"]}, "endpoints": [route]}}
        calls.append(payload)
        return {"model": MODEL, "provider": "Azure", "usage": {"cost": ".001", "completion_tokens": 30},
                "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{"type": "function",
                    "function": {"name": DOCUMENT_TOOL, "arguments": arguments}}]}}]}

    monkeypatch.setattr(import_model, "_request", gateway)
    model = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True)
    messages = [{"role": "user", "content": "Tools still awaited"}]
    tools = definition({}, True)
    assert model.estimate(messages, tool=tools) == Decimal(".318432")
    assert model.complete(messages, tool=tools) == (arguments, Decimal(".001"))
    call, = calls
    assert call["tool_choice"] == {"type": "function", "function": {"name": DOCUMENT_TOOL}}
    assert call["max_completion_tokens"] == 4096 and call["reasoning"] == {"effort": "none"}
    assert not {"parallel_tool_calls", "max_tokens"} & call.keys()
    assert call["provider"] == {"only": [PROVIDER], "allow_fallbacks": False, "require_parameters": True,
                                "zdr": True, "data_collection": "deny", "max_price": {
                                    "prompt": "0.75000000", "completion": "4.5000000", "request": "0"}}
    route["safety_retention"] = True
    with pytest.raises(ValueError, match="ZDR contract"):
        import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True).complete(messages, tool=tools)
    assert len(calls) == 1


@pytest.mark.parametrize(("arguments", "status", "reason"), [
    (' {"candidates": [{"kind":"work","modality":"planned","name":"work_update","line":1,'
     '"value_span":null,"context":null,"corrects":null,"origin":null}]} ', "accepted", None),
    ('{"candidates": [{"line":1,"line":2}]}', "failed", "duplicate JSON object key"),
    ('{"candidates": [{"kind":"work","modality":"planned","name":"work_update","line":1,"evidence":"Tools still awaited"}]}',
     "rejected_candidates", "tool evidence requires indexed selectors"),
])
def test_forced_arguments_are_retained_and_checked_before_projection(client, dataset, arguments, status, reason):
    run = str(uuid4())
    model = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True)
    registered = client.post("/api/source-evidence", headers=AUTH, json={
        "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1",
        "model_version": model.version, "scenario_id": S1, "path": f"{SCENARIOS[S1]}/eecomm/sample.pdf",
        "channel": "eecomm", "sha256": "a" * 64, "error": None,
        "records": [{"locator": "page:1", "conversation": "QA", "body": "Tools still awaited",
                     "source_time": None, "source_time_text": None, "metadata": {"snapshot": True}}],
    }).raise_for_status().json()
    rid, = registered["record_ids"]
    prepared = client.get(f"/api/source-evidence/{rid}/extraction", headers=AUTH,
                          params={"run_id": run}).raise_for_status().json()
    assert prepared["tool"] == definition({}, True)
    receipt = client.post("/api/claims", headers=AUTH, json={"source_extraction": {
        "run_id": run, "record_id": rid, "context_ids": [], "interpretation_key": prepared["interpretation_key"],
        "output": arguments, "error": None, "max_charge_usd": ".32", "charged_usd": ".01",
    }}).raise_for_status().json()
    assert receipt["status"] == status
    r, = _query("""SELECT tool_arguments, e.error, c.rejection, c.interpretation FROM import_extractions e
                   LEFT JOIN import_candidates c ON e.id=c.extraction_id WHERE run_id=:run""", run=run)
    assert json.loads(r["tool_arguments"]) == arguments
    if reason:
        assert reason in (r["rejection"] or r["error"])
    else:
        evidence = r["interpretation"]
        assert evidence["citation"]["quote"] == "Tools still awaited"
        assert evidence["modality"] == "planned" and not evidence["projectable"]
        assert evidence.get("grouping", {}).get("status") != "anchor"


@pytest.mark.parametrize("channel", ["email", "logging"])
def test_evidence_scope_does_not_hide_separate_authored_restoration(client, dataset, channel):
    run = str(uuid4())
    model = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True)
    restore = "220.142 restored at 14:15."
    proposed = "Proposed text:\nEN: Please conserve energy."
    pending = "Tools still awaited"
    if channel == "logging":
        body = f"{pending}\t{restore}"
        metadata = {"row": 1, "source_kind": "workbook", "segments": [
            {"locator": "'QA'!A1", "start": 0, "end": len(pending)},
            {"locator": "'QA'!B1", "start": len(pending) + 1, "end": len(body)},
        ]}
        filename, locator, line = "sample.xlsx", "'QA'!1:1", 1
    else:
        body = f"{proposed}\n{restore}"
        metadata = {}
        filename, locator, line = "sample.eml", "mime:1", 3
    registered = client.post("/api/source-evidence", headers=AUTH, json={
        "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1",
        "model_version": model.version, "scenario_id": S1, "path": f"{SCENARIOS[S1]}/{channel}/{filename}",
        "channel": channel, "sha256": "2" * 64, "error": None,
        "records": [{"locator": locator, "conversation": "Operations", "body": body, "metadata": metadata,
                     "source_time": "2027-01-19T13:20:00Z", "source_time_text": None}],
    }).raise_for_status().json()
    rid, = registered["record_ids"]
    prepared = client.get(f"/api/source-evidence/{rid}/extraction", headers=AUTH,
                          params={"run_id": run}).raise_for_status().json()
    variants = prepared["tool"]["function"]["parameters"]["properties"]["candidates"]["items"]["anyOf"]
    prop, = [v["properties"] for v in variants if v["properties"]["kind"].get("enum") == ["property"]]
    assert "operating_status" in prop["name"]["enum"]
    candidates = [{"kind": "property", "name": "operating_status", "value": "in_service",
                   "modality": "observed", "subject": "220.142", "time_text": "14:15", "line": line}]
    if channel == "email":
        assert prop["line"]["enum"] == [1, 3]
        candidates.append({"kind": "communication", "name": "proposed_communication",
                           "modality": "planned", "line": 2})
    client.post("/api/claims", headers=AUTH, json={"source_extraction": {
        "run_id": run, "record_id": rid, "context_ids": [], "interpretation_key": prepared["interpretation_key"],
        "output": json.dumps({"candidates": candidates}), "error": None, "max_charge_usd": "0", "charged_usd": "0",
    }}).raise_for_status()
    rows = _query("""SELECT claim_id, rejection, interpretation FROM import_candidates c
                     JOIN import_extractions e ON e.id=c.extraction_id WHERE run_id=:run ORDER BY ordinal""", run=run)
    assert rows[0]["claim_id"] and rows[0]["rejection"] is None
    if channel == "email":
        assert rows[1]["claim_id"] is None and rows[1]["interpretation"]["modality"] == "planned"
