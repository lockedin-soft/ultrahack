from json import dumps as encode, loads as parse
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import text

from backend.app import analysis_reads, analysis_workspace, main
from backend.app.analysis_reads import KNOWN_AT, SCENARIO, ReplayReads
from backend.app.claims import add_reference_records, load_configuration, submit_claim
from backend.app.import_evidence import SourceEvidence, SourceRecord, register_evidence
from backend.grid_dataset import _CIRCUITS, _STATIONS, _grid_records
from backend.import_dataset import DATASET_ID, DEFAULT_ROOT, SCENARIOS, parse_dataset_source


def test_analysis_runs_scoped_reads_and_validates_generated_view(client, monkeypatch):
    engine = main.database()
    config = load_configuration(engine, Path("data/ontology/grid-v3.yaml").read_text())
    refs = _grid_records({name: (DEFAULT_ROOT / name).read_bytes() for name in (_STATIONS, _CIRCUITS)})
    add_reference_records(engine, {"config_version": config["config_version"], "records": [
        row for row in refs if row["id"] in {"station:243", "station:328", "circuit:243-328", "circuit:243-328-2"}
    ]})

    source_path = DEFAULT_ROOT / SCENARIOS[SCENARIO] / "teams/General.json"
    raw = source_path.read_bytes()
    original = {record.locator: record for record in parse_dataset_source(DEFAULT_ROOT, source_path, "teams", raw)}
    source, trip = original["/messages/10"], original["/messages/12"]
    registered = register_evidence(engine, SourceEvidence(
        run_id=uuid4(), dataset_id=DATASET_ID, scenario_ids=[SCENARIO], config_version=config["config_version"],
        model_version="test-source", scenario_id=SCENARIO, path=source_path.relative_to(DEFAULT_ROOT).as_posix(),
        channel="teams", sha256=sha256(raw).hexdigest(),
        records=[SourceRecord(**vars(record)) for record in (source, trip)], error=None,
    ))
    projection = registered["projection_id"]
    record_id, trip_id = registered["record_ids"]
    with engine.begin() as conn:
        conn.execute(text("UPDATE import_records SET imported_at = :at WHERE id IN (:id, :trip)"),
                     {"at": KNOWN_AT - timedelta(hours=1), "id": record_id, "trip": trip_id})

    submit_claim(engine, {
        "config_version": config["config_version"], "projection_id": projection, "scenario_id": SCENARIO,
        "subject_ref": "circuit:243-328", "property": "operating_status", "value": "out_of_service",
        "observed_at": "2027-01-19T15:00:00Z", "recorded_at": "2027-01-19T16:00:00Z",
        "source_id": "test-operator",
        "provenance": {"citation": {"record_id": trip_id, "locator": trip.locator, "quote": trip.body}},
    })
    submit_claim(engine, {
        "config_version": config["config_version"], "projection_id": projection, "scenario_id": SCENARIO,
        "subject_ref": "circuit:243-328", "property": "operating_status", "value": "in_service",
        "observed_at": "2027-01-19T16:30:00Z", "recorded_at": "2027-01-19T16:30:00Z",
        "source_id": "test-operator",
    })
    submit_claim(engine, {
        "config_version": config["config_version"], "projection_id": projection, "scenario_id": SCENARIO,
        "subject_ref": "station:328", "property": "interrupted_load_mw", "value": 15,
        "observed_at": "2027-01-19T15:00:00Z", "recorded_at": "2027-01-19T16:00:00Z",
        "source_id": "test-operator",
    })
    at = datetime.fromisoformat("2027-01-19T16:45:00+00:00")
    replay = ReplayReads(engine, projection)
    measure = replay.query_facts(at, property="interrupted_load_mw")["rows"][0]
    assert (measure["value"], measure["unit"]) == (15, "MW")
    assert replay.query_incidents(at) == {"rows": [], "matched": 0}
    circuits = replay.find_assets(at, query="Arlon–Bastogne")
    assert {row["asset_ids"][0] for row in circuits["rows"]} == {"circuit:243-328", "circuit:243-328-2"}
    outage = replay.query_facts(at - timedelta(minutes=30), property="operating_status", value="Out of service", asset_type="circuit")
    assert [row["value"] for row in outage["rows"]] == ["out_of_service"]
    assert replay.query_facts(at - timedelta(minutes=30), property="operating_status", asset_type="station")["rows"] == []

    monkeypatch.setenv("ULTRAHACK_AGENT_PROJECTION_ID", projection)
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "test-analysis-token")
    monkeypatch.setenv("ULTRAHACK_AGENT_API_KEY", "fixture-key")
    monkeypatch.setenv("ULTRAHACK_AGENT_MODEL", "fixture/model")
    monkeypatch.setenv("ULTRAHACK_AGENT_PROVIDER", "fixture")
    monkeypatch.delenv("ULTRAHACK_AGENT_DATABASE_URL", raising=False)
    plan = iter([
        ("search_reports", {"record_id": record_id, "at": "14:00"}),
        ("search_reports", {"query": '"offshore loss"', "at": "17:45"}),
        ("query_facts", {"subject_ids": ["circuit:243-328"], "at": "16:15"}),
        ("neighbors", {"station_id": "station:328", "hops": 1}),
        ("query_facts", {"subject_ids": ["circuit:243-328"]}),
        ("query_facts", {"property": "operating_status", "group_by_value": True, "at": "16:15"}),
        ("present", {"answer": "Invalid view", "views": [{"kind": "table", "title": "Result", "row_ids": ["invented"]}]}),
        ("present", {"answer": "The original report is attached [R1]. The earlier status was out of service [R2].",
                     "citation_ids": ["R1"], "views": [
            {"kind": "map", "title": "Arlon–Bastogne", "row_ids": ["R2", "R3", "R4"]},
            {"kind": "comparison", "title": "Circuit status across replay", "row_ids": ["R2", "R5"]},
            {"kind": "metrics", "title": "Status count", "row_ids": ["R6"]},
            {"kind": "bar_chart", "title": "Operating status breakdown", "row_ids": ["R6"]},
        ]}),
    ])
    observations = []
    provider_details = [{"type": "reasoning.encrypted", "data": "fixture"}]

    def completion_request(url, *, json: dict, **kwargs):
        assert url == "https://openrouter.ai/api/v1/chat/completions"
        assert json["provider"] == {
            "order": ["fixture"], "allow_fallbacks": False, "require_parameters": True,
            "zdr": True, "data_collection": "deny",
        }
        assert "parallel_tool_calls" not in json
        messages = json["messages"]
        if messages[-1]["role"] == "tool":
            observations.append(parse(messages[-1]["content"]))
            assert messages[-2]["reasoning_details"] == provider_details
        tool, arguments = next(plan)
        assert tool in {item["function"]["name"] for item in json["tools"]}
        call = {"id": f"tool-{len(observations)}", "type": "function",
                "function": {"name": tool, "arguments": encode(arguments)}}
        return SimpleNamespace(status_code=200, json=lambda: {
            "choices": [{"message": {"tool_calls": [call], "reasoning_details": provider_details}}],
        })

    monkeypatch.setattr(analysis_workspace, "post", completion_request)
    body = {"question": "Compare the reports and map the circuits.", "playhead": "17:45"}
    assert client.post("/api/analysis", json=body).status_code == 401
    response = client.post("/api/analysis", json=body, headers={"Authorization": "Bearer test-analysis-token"})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["projection_id"] == projection
    assert result["playhead"] == "17:45"
    assert observations[0]["rows"] == []
    assert observations[1]["rows"][0]["source"]["locator"] == source.locator
    assert {row["asset_ids"][0] for row in observations[3]["rows"]} == {"circuit:243-328", "circuit:243-328-2"}
    assert "row IDs" in observations[6]["error"]
    expected_path = source_path.relative_to(DEFAULT_ROOT).as_posix()
    assert result["sources"][0]["path"] == expected_path
    assert result["answer_reference_ids"] == ["R1", "R2"]
    references = {row["id"]: row for row in result["references"]}
    assert references["R1"]["source"]["quote"]
    assert references["R1"]["source"]["reported_at"] == "2027-01-19T15:05:00+01:00"
    assert references["R2"]["read_at"] == "16:15"
    assert references["R2"]["source"]["path"] == expected_path
    assert references["R2"]["source"]["locator"] == trip.locator
    assert references["R3"]["source"]["path"] == "grid/circuits.csv"
    assert references["R5"]["source"] is None
    assert references["R6"]["count_basis"] == {
        "count": 1, "cited": 1, "total_sources": 1, "sources": [references["R2"]["source"]],
    }
    assert "claim_id" not in references["R2"]
    assert "record_id" not in references["R2"]["source"]
    assert result["views"][0]["rows"][0]["value"] == "out_of_service"
    assert result["views"][0]["rows"][0]["at"] == "2027-01-19T16:00:00+01:00"
    assert [row["value"] for row in result["views"][1]["rows"]] == ["out_of_service", "in_service"]
    assert result["views"][2]["rows"][0]["value"] == 1
    assert result["views"][3]["rows"][0]["unit"] == "facts"


def test_generated_answer_rejects_invented_inline_reference():
    args = analysis_workspace.Presentation(answer="Restored [R9]")
    question = analysis_workspace.Question(question="When was it restored?", playhead="17:45")
    with pytest.raises(ValueError, match="only returned row IDs"):
        analysis_workspace._presentation(args, {}, [], question, "projection")


def test_named_incident_lookup_returns_the_full_matching_history(monkeypatch):
    markers = [
        {"at": "2027-01-19T15:12:00+01:00", "available_at": "2027-01-19T15:13:00+01:00", "state": "out",
         "text": "Both circuits went out.", "report_id": "initial", "source": {"path": "outage.log"}},
        {"at": "2027-01-19T18:48:00+01:00", "available_at": "2027-01-19T19:00:00+01:00", "state": "out",
         "text": "One circuit returned to service.", "report_id": "restoration", "source": {"path": "update.log"}},
    ]
    incident = {"id": "case-1", "title": "Arlon–Bastogne outage", "phase_markers": markers,
                "subjects": ["circuit:243-328"], "actions": []}
    unrelated = {**incident, "id": "case-2", "title": "Bastogne 220 kV operating restriction"}
    monkeypatch.setattr(analysis_reads, "read_incidents", lambda *args, **kwargs: {"incidents": [incident, unrelated]})
    replay = ReplayReads(None, "projection")
    at = datetime.fromisoformat("2027-01-19T20:30:00+01:00")

    result = replay.query_incidents(at, query="arlon-bastogne")

    assert result == replay.query_incidents(at, incident_id="case-1")
    assert [row["report_id"] for row in result["rows"]] == ["restoration", "initial"]
    assert [row["source"]["path"] for row in result["rows"]] == ["update.log", "outage.log"]
    assert {row["report_id"] for row in replay.query_incidents(at)["rows"]} == {"restoration"}


def test_parallel_tool_calls_share_the_investigation_read_budget(monkeypatch):
    read_times = []

    def query_facts(self, at, **filters):
        read_times.append(at)
        return {"rows": []}

    monkeypatch.setattr(ReplayReads, "query_facts", query_facts)
    calls = [{"id": f"read-{i}", "type": "function",
              "function": {"name": "query_facts", "arguments": "{}"}}
             for i in range(analysis_workspace.MAX_CALLS + 1)]
    presentation = {"id": "present", "type": "function",
                    "function": {"name": "present", "arguments": '{"answer":"No reports."}'}}

    def complete(messages, final):
        if final:
            assert [message["tool_call_id"] for message in messages if message["role"] == "tool"] == [call["id"] for call in calls]
            assert "Read budget reached" in messages[-1]["content"]
        return {"tool_calls": [presentation] if final else calls}

    result = analysis_workspace.investigate(SimpleNamespace(execution_options=lambda **options: None),
                                            analysis_workspace.Question(question="Check the replay", playhead="17:45"),
                                            complete=complete)
    assert len(result["trace"]) == len(read_times) == analysis_workspace.MAX_CALLS


def test_generated_measure_views_reject_incomparable_rows():
    power = {"property": "interrupted_load_mw", "unit": "MW", "value": 10}
    customers = {"property": "customers_without_power", "unit": "customers", "value": 50}
    analysis_workspace._validate_view("metrics", [power, customers])
    with pytest.raises(ValueError, match="single property and unit"):
        analysis_workspace._validate_view("bar_chart", [power, customers])
    with pytest.raises(ValueError, match="finite numeric values"):
        analysis_workspace._validate_view("metrics", [{"value": True}])
    with pytest.raises(ValueError, match="two different replay times"):
        analysis_workspace._validate_view("comparison", [{**power, "fact_key": "one", "as_of": "17:45"}])
