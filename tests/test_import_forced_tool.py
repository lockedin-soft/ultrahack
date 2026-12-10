import json
from dataclasses import asdict
from decimal import Decimal
from hashlib import sha256
from uuid import uuid4

import pytest

from backend.app import import_model
from backend.app.import_tool import DOCUMENT_TOOL, FULL_MODEL, MODEL, PROVIDER, definition
from test_conversational_import import AUTH, DATA, DATASET_ID, S1, S2, SCENARIOS, _query, _sample, dataset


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


@pytest.mark.parametrize("forced", [True, False])
def test_identical_workbook_action_titles_keep_distinct_source_extractions(client, dataset, forced):
    run = str(uuid4())
    relative = "logging/Crisis_Logging_SYN-2027-S1.xlsx"
    records = [asdict(r) for r in _sample(S1, relative) if r.locator in {"'ACTIES'!24:24", "'ACTIES'!26:26"}]
    assert len(records) == 2
    version = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True).version if forced else "manual-qa"
    registered = client.post("/api/source-evidence", headers=AUTH, json={
        "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1",
        "model_version": version, "scenario_id": S1, "path": f"{SCENARIOS[S1]}/{relative}",
        "channel": "logging", "sha256": sha256((DATA / SCENARIOS[S1] / relative).read_bytes()).hexdigest(),
        "error": None, "records": records,
    }).raise_for_status().json()
    candidates = [{"kind": "work", "modality": "asserted", "name": "incident_action", "line": 1}]
    keys = set()
    for record_id in registered["record_ids"]:
        prepared = client.get(f"/api/source-evidence/{record_id}/extraction", headers=AUTH,
                              params={"run_id": run}).raise_for_status().json()
        assert prepared["status"] == "pending" and ("tool" in prepared) == forced
        key = prepared["interpretation_key"]
        keys.add(key)
        receipt = client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            "run_id": run, "record_id": record_id, "context_ids": [], "interpretation_key": key,
            "output": json.dumps({"candidates": candidates} if forced else candidates), "error": None,
            "max_charge_usd": "0", "charged_usd": "0",
        }}).raise_for_status().json()
        assert receipt["status"] == "accepted"
    assert len(keys) == 2


def test_full_azure_reserves_maximum_of_advertised_tiers_without_repricing_usage(monkeypatch):
    base = {"prompt": ".0000025", "completion": ".000015", "input_cache_read": ".00000025"}
    tiers = [
        {"min_prompt_tokens": 272000, "prompt": ".000005", "completion": ".0000225", "input_cache_read": ".0000005"},
        {"min_prompt_tokens": 750000, "completion": ".000025", "request": ".003"},
    ]
    route = {"tag": PROVIDER, "model_id": FULL_MODEL, "context_length": 1050000, "max_completion_tokens": 128000,
             "safety_retention": False, "supported_parameters": ["reasoning", "tools", "tool_choice",
                  "max_completion_tokens", "structured_outputs"], "pricing": {**base, "overrides": tiers}}
    sent = []

    def gateway(_key, path, _error, payload=None):
        if path == "endpoints/zdr":
            return {"data": [route]}
        if payload is None:
            return {"data": {"id": FULL_MODEL, "architecture": {"input_modalities": ["text"],
                              "output_modalities": ["text"]}, "endpoints": [route]}}
        sent.append(payload)
        return {"model": FULL_MODEL, "provider": "Azure", "usage": {"cost": ".0025", "completion_tokens": 45},
                "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{"type": "function",
                    "function": {"name": DOCUMENT_TOOL, "arguments": '{"candidates":[]}'}}]}}]}

    monkeypatch.setattr(import_model, "_request", gateway)
    model = import_model.OpenRouter("test", FULL_MODEL, PROVIDER, 4096, forced_tool=True)
    messages = [{"role": "user", "content": "QA"}]
    tool = definition({}, True)
    assert model.estimate(messages, tool=tool) == Decimal("5.3554")
    assert model.complete(messages, tool=tool)[1] == Decimal(".0025")
    assert {key: Decimal(rate) for key, rate in sent[0]["provider"]["max_price"].items()} == {
        "prompt": Decimal(5), "completion": Decimal(25), "request": Decimal(".003"),
    }

    for unknown in ({"internal_reasoning": ".001"}, {"conditions": {}}, {"min_prompt_tokens": True},
                    {"input_cache_read": ".01"}):
        route["pricing"]["overrides"] = [{**tiers[0], **unknown}]
        with pytest.raises(ValueError, match="cannot bound"):
            import_model.OpenRouter("test", FULL_MODEL, PROVIDER, 4096, forced_tool=True).complete(messages, tool=tool)
    assert len(sent) == 1


@pytest.mark.parametrize(("arguments", "status", "reason"), [
    (' {"candidates": [{"kind":"work","modality":"planned","name":"work_update","line":1,'
     '"value":"still awaited","context":null,"corrects":null,"origin":null}]} ', "accepted", None),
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
        assert evidence["value"] == evidence["value_citation"]["quote"] == "still awaited"
        assert evidence["value_citation"]["start"] == len("Tools ")
        assert evidence["value_citation"]["end"] == len("Tools still awaited")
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


def _native_record(client, scenario, channel, path, record):
    run = str(uuid4())
    model = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True)
    registered = client.post("/api/source-evidence", headers=AUTH, json={
        "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [scenario], "config_version": "grid-v1",
        "model_version": model.version, "scenario_id": scenario, "path": f"{SCENARIOS[scenario]}/{channel}/{path}",
        "channel": channel, "sha256": "8" * 64, "error": None,
        "records": [{"locator": record.locator, "body": record.body, "conversation": record.conversation,
                     "source_time": record.source_time.isoformat() if record.source_time else None,
                     "source_time_text": record.source_time_text, "metadata": record.metadata}],
    }).raise_for_status().json()
    rid, = registered["record_ids"]
    prepared = client.get(f"/api/source-evidence/{rid}/extraction", headers=AUTH,
                          params={"run_id": run}).raise_for_status().json()

    def submit(*candidates):
        response = client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            "run_id": run, "record_id": rid, "context_ids": [], "interpretation_key": prepared["interpretation_key"],
            "output": json.dumps({"candidates": candidates}), "error": None, "max_charge_usd": "0", "charged_usd": "0",
        }}).raise_for_status().json()
        return response, _query("""SELECT claim_id, rejection, interpretation FROM import_candidates c
                             JOIN import_extractions e ON e.id=c.extraction_id WHERE run_id=:run ORDER BY ordinal""", run=run)

    return prepared, submit


def test_native_pdf_wrap_keeps_preparation_and_publication_separate(client, dataset):
    pdf_name = "EECOMM_SYN-2027-S1_v04_1755.pdf"
    page = next(r for r in _sample(S1, f"eecomm/{pdf_name}") if r.locator == "page:1")
    prepared, submit = _native_record(client, S1, "eecomm", pdf_name, page)
    current = json.loads(prepared["messages"][1]["content"])["current"]
    plan, = [c for c in current["clauses"] if "PREPARED (not\nactivated)" in c["text"]]
    publication, = [c for c in current["clauses"] if c["text"].startswith("call to reduce consumption published")]
    assert "published" not in plan["text"] and "not" not in publication["text"]
    excerpt = "PREPARED (not\nactivated)"
    proposal = {"kind": "work", "name": "work_update", "modality": "planned", "span": plan["span"], "value": excerpt}
    _, (planned, published, invalid, mixed, false_fact) = submit(
        proposal, {"kind": "communication", "name": "source_report", "modality": "action_taken", "span": publication["span"]},
        {**proposal, "span": "p0"}, {**proposal, "line": 8}, {**proposal, "modality": "observed"},
    )
    for row, clause in ((planned, plan), (published, publication)):
        evidence = row["interpretation"]
        cite = evidence["citation"]
        assert cite["quote"] == page.body[cite["start"]:cite["end"]] == clause["text"]
        assert cite["locator"] == "page:1" and row["claim_id"] is None
        assert evidence.get("grouping", {}).get("status") != "anchor" and evidence["origin"]["type"] != "independent"
    assert planned["interpretation"]["citation"]["last_line"] == planned["interpretation"]["citation"]["first_line"] + 1
    value_cite = planned["interpretation"]["value_citation"]
    assert value_cite["quote"] == page.body[value_cite["start"]:value_cite["end"]] == excerpt
    assert value_cite["locator"] == "page:1"
    assert [r["rejection"] for r in (invalid, mixed, false_fact)] == [
        "unknown PDF clause selector", "unsupported document evidence fields", "explicit non-activated preparation is planned evidence",
    ]
    projection = _query("SELECT projection_id FROM import_runs")[0]["projection_id"]
    scope = {"scenario_id": S1, "projection_id": projection, "valid_at": "2027-01-20T00:00:00Z"}
    evidence = client.get("/api/source-evidence", headers=AUTH, params=scope).raise_for_status().json()
    stored, = evidence["records"]
    assert (stored["channel"], stored["locator"], stored["body"]) == ("eecomm", "page:1", page.body)
    assert stored["path"].endswith(pdf_name)
    saved_plan, = [item for item in stored["interpretations"] if item["interpretation"]["modality"] == "planned"]
    assert saved_plan["claim_id"] is None
    assert saved_plan["interpretation"]["citation"]["quote"] == plan["text"]
    facts = client.get("/api/facts", params=scope).raise_for_status().json()
    assert facts["facts"] == []

    _, submit_without_plan = _native_record(client, S1, "eecomm", "separate-replay.pdf", page)
    receipt, (rejected, supplemented) = submit_without_plan({**proposal, "modality": "asserted"})
    assert receipt["status"] == "rejected_candidates" and rejected["rejection"] == false_fact["rejection"]
    assert supplemented["interpretation"]["extraction_rule"] == "explicit-pdf-preparation-v1"
    assert supplemented["interpretation"]["citation"]["quote"] == plan["text"]
    assert supplemented["interpretation"]["modality"] == "planned" and supplemented["claim_id"] is None

    # A separate NCCN source really reports activation; its assertion is not ground truth or part of the PDF plan.
    email_name = "1805_EXERCISE_NCCN_situation_update_18_00_ele.eml"
    email, = _sample(S1, f"email/{email_name}")
    line, = [i for i, text in enumerate(email.body.split("\n"), 1) if "has activated load-shedding" in text]
    _, submit_email = _native_record(client, S1, "email", email_name, email)
    receipt, (reported,) = submit_email({"kind": "communication", "modality": "asserted",
                                        "name": "activation_report", "line": line})
    assert receipt["status"] == "accepted" and reported["interpretation"]["modality"] == "asserted"
    assert "has activated load-shedding" in reported["interpretation"]["citation"]["quote"]


def test_native_restoration_distinguishes_method_from_uncertainty(client, dataset):
    from dataclasses import replace

    raw = next(r for r in _sample(S2, "teams/General.json") if r.locator == "/messages/36")
    prepared, submit = _native_record(client, S2, "teams", "General.json", raw)
    control = {"kind": "occurrence", "name": "supply_restored", "modality": "observed", "line": 1,
               "subject": "Brussels-Sud 150 kV", "time_text": "09u40"}
    variant = prepared["tool"]["function"]["parameters"]["properties"]["candidates"]["items"]["anyOf"]
    occurrence, = [v for v in variant if v["properties"]["kind"].get("enum") == ["occurrence"]]
    assert "occurrence_reference" not in occurrence["properties"]
    assert "method" in occurrence["properties"]["qualifier"]["anyOf"][0]["description"]
    receipt, (event,) = submit(control)
    assert receipt["status"] == "accepted" and event["interpretation"]["grouping"]["status"] == "anchor"
    evidence = event["interpretation"]
    assert evidence["qualifier"] is None and evidence["event_at"].endswith("08:40:00Z")
    assert evidence["source_available_at"].endswith("08:41:00Z") and "via tweede kabel" in evidence["citation"]["quote"]
    restricted = replace(raw, body=raw.body + " Subject to confirmation.")
    _, submit_restricted = _native_record(client, S2, "teams", "qualified.json", restricted)
    _, (uncertain,) = submit_restricted({**control, "qualifier": "Subject to confirmation"})
    assert uncertain["interpretation"]["grouping"]["status"] == "unresolved"
    assert uncertain["interpretation"]["qualifier"] == "Subject to confirmation" and uncertain["claim_id"] is None


def test_read_only_audit_filters_exact_cohorts_and_returns_original_context(client, dataset, monkeypatch):
    run_id = str(uuid4())
    model = import_model.OpenRouter("test", MODEL, PROVIDER, 4096, forced_tool=True)

    def register(scenario, bodies):
        return client.post("/api/source-evidence", headers=AUTH, json={
            "run_id": run_id, "dataset_id": DATASET_ID, "scenario_ids": [S1, S2],
            "config_version": "grid-v1", "model_version": model.version, "scenario_id": scenario,
            "path": f"{SCENARIOS[scenario]}/teams/operations.json", "channel": "teams",
            "sha256": "a" * 64, "error": None,
            "records": [
                {"locator": f"/messages/{index}", "conversation": "Operations", "body": body,
                 "source_time": f"2027-01-19T13:{index:02}:00Z", "source_time_text": None, "metadata": {}}
                for index, body in enumerate(bodies)
            ],
        }).raise_for_status().json()

    s1 = register(S1, ["First report.", "Second report.", "Check that circuit.", "Check this one.",
                       "Heading.", "Two proposals here."])
    prior_ids = s1["record_ids"][:2][::-1]
    first_rejected, second_rejected, empty, mixed = s1["record_ids"][2:]
    s2_empty, = register(S2, ["Another heading."])["record_ids"]

    def extract(record_id, context, arguments):
        prepared = client.get(f"/api/source-evidence/{record_id}/extraction", headers=AUTH,
                              params={"run_id": run_id, "context_ids": context}).raise_for_status().json()
        return client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            "run_id": run_id, "record_id": record_id, "context_ids": context,
            "interpretation_key": prepared["interpretation_key"], "output": arguments, "error": None,
            "max_charge_usd": "0", "charged_usd": "0",
        }}).raise_for_status().json()["status"]

    invalid = {"kind": "communication", "name": "source_report", "modality": "asserted", "line": 99}
    raw_rejected = json.dumps({"candidates": [invalid]}, indent=2)
    raw_empty = '{"candidates":[]}'
    assert extract(first_rejected, prior_ids, raw_rejected) == "rejected_candidates"
    assert extract(second_rejected, [], raw_rejected) == "rejected_candidates"
    assert extract(empty, [], raw_empty) == "accepted"
    assert extract(s2_empty, [], raw_empty) == "accepted"
    assert extract(mixed, [], json.dumps({"candidates": [invalid, {**invalid, "line": 1}]})) == "rejected_candidates"

    url = f"/api/import-runs/{run_id}/records"
    params = {"outcome": "all_rejected"}
    monkeypatch.delenv("ULTRAHACK_AUDIT_TOKEN", raising=False)
    assert client.get(url, headers=AUTH, params=params).status_code == 503
    monkeypatch.setenv("ULTRAHACK_AUDIT_TOKEN", "qa-audit")
    audit_auth = {"Authorization": "Bearer qa-audit"}
    assert client.get(url, params=params).status_code == 401
    assert client.get(url, headers=AUTH, params=params).status_code == 401
    assert client.post("/api/source-evidence", headers=audit_auth, json={}).status_code == 401
    assert client.get(f"/api/import-runs/{uuid4()}/records", headers=audit_auth, params=params).status_code == 404

    response = client.get(url, headers=audit_auth, params={**params, "limit": 1})
    assert response.headers["cache-control"] == "no-store"
    first_page = response.raise_for_status().json()
    assert first_page["run"]["id"] == run_id
    assert first_page["run"]["projection_id"] == s1["projection_id"]
    assert first_page["next_after"] == first_page["records"][0]["extraction"]["id"]
    second_page = client.get(url, headers=audit_auth, params={
        **params, "limit": 1, "after": first_page["next_after"],
    }).raise_for_status().json()
    assert second_page["next_after"] is None
    records = {row["record"]["id"]: row for row in first_page["records"] + second_page["records"]}
    assert set(records) == {first_rejected, second_rejected}

    rejected = records[first_rejected]
    assert rejected["record"]["body"] == "Check that circuit."
    assert rejected["record"]["locator"] == "/messages/2"
    assert rejected["extraction"]["tool_arguments"] == raw_rejected
    assert rejected["proposals"][0]["candidate"] == invalid
    assert "outside the cited record" in rejected["proposals"][0]["rejection"]
    assert [row["id"] for row in rejected["preceding"]] == prior_ids
    assert [row["body"] for row in rejected["preceding"]] == ["Second report.", "First report."]

    result = client.get(url, headers=audit_auth, params={
        "outcome": "empty_response", "scenario_id": S1,
    }).raise_for_status().json()
    row, = result["records"]
    assert row["record"]["id"] == empty
    assert row["extraction"]["tool_arguments"] == raw_empty
    assert row["proposals"] == []
