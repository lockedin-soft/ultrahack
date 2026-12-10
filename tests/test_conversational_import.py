from __future__ import annotations

import json
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

import pytest
from sqlalchemy import text

from backend.app import import_model, imports, main
from backend.app.import_interpretation import available
from backend.app.import_sources import parse_source

DATA = Path(__file__).resolve().parents[1] / "data" / "1_dataset_for_teams"
S1, S2, S3 = imports.SCENARIOS
AUTH = {"Authorization": "Bearer qa-import"}
REQUEST = {"dataset_id": "elia-exercise", "scenario_ids": [S1], "config_version": "grid-v1"}
CHAT = "whatsapp/WhatsApp Chat - CC Sud terrain.txt"


def _sample(scenario, relative):
    p = DATA / imports.SCENARIOS[scenario] / relative
    return parse_source(p, p.parent.name, p.read_bytes())


def _wait(client, identifier):
    end = monotonic() + 8
    while monotonic() < end:
        response = client.get(f"/api/imports/{identifier}", headers=AUTH)
        assert response.status_code == 200, response.text
        run = response.json()
        if run["status"] != "running":
            return run
        sleep(.025)
    pytest.fail(f"import did not reach a terminal state: {run}")


def _start(client, **request):
    response = client.post("/api/imports", headers=AUTH, json={**REQUEST, **request})
    assert response.status_code == 202, response.text
    return response.json()["id"]


def _query(sql):
    with main.database().connect() as conn:
        return conn.execute(text(sql)).mappings().all()


@pytest.fixture
def dataset(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    monkeypatch.setenv("ULTRAHACK_DATASET_ROOT", str(tmp_path))
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text()
    assert client.post("/api/configurations", json={"yaml": profile}).status_code == 200
    refs = [
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.142"]},
        {"id": "station:b1", "type": "station", "aliases": ["Bastogne"]},
        {"id": "station:b2", "type": "station", "aliases": ["Bastogne"]},
        {"id": "contact:amelie@example.test", "type": "contact", "aliases": ["Amélie Masson"], "rosters": {S1: {}}},
    ]
    assert client.post("/api/reference-records", json={"config_version": "grid-v1", "records": refs}).status_code == 200
    path = tmp_path / imports.SCENARIOS[S1] / CHAT
    path.parent.mkdir(parents=True)
    path.write_bytes((DATA / imports.SCENARIOS[S1] / CHAT).read_bytes())
    return path


def _claim(body, **fields):
    return {"kind": "property", "modality": "asserted", "name": "operating_status", "value": "in_service",
            "subject": "220.142", "evidence": body, "time_text": None, **fields}


def test_conversational_api_persists_citations_versions_and_chronology(client, dataset, monkeypatch):
    entered, release = Event(), Event()
    seen = []

    class Model:
        version = "qa"

        def estimate(self, messages):
            return Decimal(".01")

        def complete(self, messages):
            request = json.loads(messages[1]["content"])
            seen.append(request)
            if len(seen) == 1:
                entered.set()
                assert release.wait(5)
            body = request["current"]["body"]
            if body.startswith("C'est le TP"):
                prior = next(r for r in request["preceding"] if r["body"].startswith("Herstal-Zoning"))
                assert all("tous les départs repris" not in r["body"] for r in request["preceding"])
                candidates = [
                    {"kind": "occurrence", "modality": "asserted", "name": "equipment_failure", "subject": "Herstal-Zoning",
                     "evidence": body, "context": [{"record_id": prior["record_id"], "quote": "Herstal-Zoning"}]},
                    _claim("invented evidence"),
                ]
            elif body.startswith("220.142 en service!"):
                candidates = [_claim(body)]
            elif body.startswith("Arrivé Bastogne"):
                candidates = [_claim(body, subject="Bastogne", value="restricted")]
            elif "Canons à chaleur demandés" in body:
                candidates = [{"kind": "work", "modality": "planned", "name": "deicing", "evidence": body,
                               "work_state": "requested"}]
            elif "Camion de Namur" in body:
                return "not a JSON array", Decimal(".001")
            elif body.startswith("220.142 out of service since"):
                candidates = [_claim(body, value="out_of_service", time_text="18:48")]
            elif body.startswith("220.142 restricted tomorrow"):
                # Even a mislabelled model candidate cannot hide the question
                # and schedule in the same source line by cropping them out.
                candidates = [_claim("220.142 restricted", value="restricted")]
            else:
                candidates = []
            return json.dumps(candidates), Decimal(".001")

    monkeypatch.setattr(imports.OpenRouter, "from_env", lambda: Model())
    assert client.post("/api/imports", json=REQUEST).status_code == 401
    assert client.post("/api/imports", headers=AUTH, json={**REQUEST, "path": "/tmp"}).status_code == 422
    run_id = _start(client)
    try:
        assert entered.wait(5)
        assert _start(client) == run_id
        assert client.get(f"/api/imports/{run_id}").status_code == 401
        assert client.post("/api/imports", headers=AUTH, json={**REQUEST, "scenario_ids": [S2]}).status_code == 409
        active = client.get(f"/api/imports/{run_id}", headers=AUTH).json()
        assert active["status"] == "running" and Decimal(active["reserved_usd"]) == Decimal(".01")
    finally:
        release.set()
    run = _wait(client, run_id)
    assert run["status"] == "incomplete"
    source = next(s for s in run["sources"] if s["channel"] == "whatsapp")
    assert source["unavailable"][0]["payload"]["reference"] == "sectionneur_220_givre.jpg"
    assert source["record_count"] == source["processed_count"] == 21
    assert any("invalid extraction output" in error["reason"] for error in source["errors"])
    interpretations = [r["interpretation"] for r in _query("SELECT interpretation FROM import_candidates WHERE rejection IS NULL")]
    failure = next(c for c in interpretations if c["name"] == "equipment_failure")
    assert failure["context"][0]["locator"] == "L10"
    assert failure["citation"]["locator"] == "L14"
    ambiguous = next(c for c in interpretations if c["subject"] == "Bastogne")
    assert ambiguous["candidate_ids"] == ["station:b1", "station:b2"] and not ambiguous["projectable"]
    work = next(c for c in interpretations if c["kind"] == "work")
    assert work["modality"] == "planned" and work["work_target"] is None
    assert _query("SELECT rejection FROM import_candidates WHERE rejection IS NOT NULL")[0]["rejection"].startswith("evidence quote")
    assert _query("SELECT invalid_output FROM import_extractions WHERE invalid_output IS NOT NULL")
    assert _query("SELECT source_id FROM claims") == [{"source_id": "amelie@example.test"}]

    def get_fact(valid, known, scenario=S1):
        r = client.get("/api/facts/circuit:test.operating_status", params={"scenario_id": scenario,
                       "projection_id": run["projection_id"], "valid_at": valid, "known_at": known})
        assert r.status_code == 200, r.text
        return r.json()

    known = run["finished_at"]
    available = "2027-01-19T17:49:00Z"
    before = "2027-01-19T17:48:59Z"
    assert get_fact(before, known)["fact"] is None
    assert get_fact(available, known)["fact"]["value"] == "in_service"
    assert get_fact(available, run["started_at"])["fact"] is None
    assert get_fact(available, known, S2)["fact"] is None
    first_count = len(seen)
    repeat = _wait(client, _start(client))
    assert repeat["projection_id"] == run["projection_id"]
    assert len(seen) == first_count + 1  # malformed response can retry, never accepted interpretations
    assert _query("SELECT count(*) AS n FROM import_records")[0]["n"] == 21
    assert _query("SELECT count(*) AS n FROM fact_versions")[0]["n"] == 1
    assert _query("SELECT count(*) AS n FROM ontology_tasks")[0]["n"] == 0

    with dataset.open("a", encoding="utf-8") as file:
        file.write("\n19/01/2027, 21:00 - Amélie Masson: 220.142 out of service since 18:48.\n")
        file.write("19/01/2027, 21:01 - Amélie Masson: 220.142 restricted tomorrow?\n")
    latest = _wait(client, _start(client))
    assert _query("SELECT count(DISTINCT sha256) AS n FROM import_records")[0]["n"] == 2
    assert not any(c["value"] == "out_of_service" for c in get_fact(available, latest["finished_at"])["evidence"])
    after = get_fact("2027-01-19T20:00:00Z", latest["finished_at"])["evidence"]
    late = next(c for c in after if c["value"] == "out_of_service")
    assert late["observed_at"] == "2027-01-19T17:48:00Z"
    assert not any(c["value"] == "restricted"
                   for c in get_fact("2027-01-19T20:02:00Z", latest["finished_at"])["evidence"])
    assert len(get_fact(available, known)["evidence"]) == 1


def test_representative_files_from_all_scenarios_reach_postgres(client, dataset, monkeypatch):
    root = dataset.parents[2]
    samples = [
        (S1, "teams/CCC.json"),
        (S2, "calls/0753_call_Fire_rescue_to_CCNO.txt"),
        (S2, "transcripts/0800_transcript_Main_crisis_room.txt"),
        (S2, "email/0932_EXERCISE_Press_release_09_30_restoration.eml"),
        (S3, "jabber/SYN_S3_CCP_CCI.txt"),
    ]
    for scenario, relative in samples:
        path = Path(imports.SCENARIOS[scenario]) / relative
        destination = root / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes((DATA / path).read_bytes())
    malformed = root / imports.SCENARIOS[S2] / "calls/0000_unreadable.txt"
    malformed.write_bytes(b"\xff")

    class Model:
        version = "format-qa"

        def estimate(self, messages):
            return Decimal(".001")

        def complete(self, messages):
            body = json.loads(messages[1]["content"])["current"]["body"]
            if "OVD: ter plaatse Pepingen" in body:
                claim = {"kind": "occurrence", "name": "safety_confirmation", "modality": "asserted",
                         "evidence": "Antwoord: ja, volledige post spanningsloos sinds 07u42.",
                         "time_text": "07u42"}
                return json.dumps([claim]), Decimal("0")
            return "[]", Decimal("0")

    monkeypatch.setattr(imports.OpenRouter, "from_env", lambda: Model())
    run = _wait(client, _start(client, scenario_ids=[S1, S2, S3]))
    assert run["progress"]["failed"] >= 1
    broken = next(source for source in run["sources"] if source["path"].endswith(malformed.name))
    assert broken["status"] == "failed" and broken["errors"][0]["stage"] == "parse"
    rows = _query("""
        SELECT DISTINCT scenario_id, channel FROM import_records r
        JOIN import_extractions e ON e.record_id = r.id WHERE e.status = 'accepted'
    """)
    assert {(r["scenario_id"], r["channel"]) for r in rows} == {
        (S1, "teams"), (S1, "whatsapp"), (S2, "calls"), (S2, "transcripts"), (S2, "email"), (S3, "jabber")}
    call = _query("""
        SELECT r.metadata, c.interpretation FROM import_candidates c
        JOIN import_extractions e ON e.id = c.extraction_id JOIN import_records r ON r.id = e.record_id
    """)[0]
    assert call["metadata"]["attribution"]["logger"] == "Kim Vermeiren"
    assert call["interpretation"]["attribution"]["status"] == "unresolved"
    assert call["interpretation"]["event_at"] == "2027-02-11T06:42:00Z"


@pytest.mark.parametrize("charge", [Decimal(".55"), None], ids=["known-cost", "unknown-cost"])
def test_budget_stop_before_dispatch(client, dataset, monkeypatch, charge):
    calls = []

    class Model:
        version = "budget"

        def estimate(self, messages):
            return Decimal(".6")

        def complete(self, messages):
            calls.append(messages)
            if charge is None:
                raise ValueError("provider charge unknown")
            return "[]", charge

    monkeypatch.setattr(imports.OpenRouter, "from_env", lambda: Model())
    run = _wait(client, _start(client))
    assert run["status"] == "incomplete" and run["error"] == "budget_stop"
    assert len(calls) == 1
    assert Decimal(run["unconfirmed_usd"]) == (Decimal(".6") if charge is None else 0)
    assert Decimal(run["spent_usd"]) == (charge or 0) and Decimal(run["reserved_usd"]) == 0
    assert _query("SELECT count(*) AS n FROM import_records")[0]["n"] == 21


def test_abandoned_run_is_reported_without_resuming(client, dataset):
    identifier = str(uuid4())
    with main.database().begin() as conn:
        conn.execute(text("""
            INSERT INTO import_runs (id,dataset_id,scenario_ids,config_version,extractor_version,status,started_at,reserved_usd)
            VALUES (:id,'elia-exercise','["SYN-2027-S1"]','grid-v1','old','running',now(),.25)
        """), {"id": identifier})
    run = _wait(client, identifier)
    assert run["status"] == "interrupted" and Decimal(run["unconfirmed_usd"]) == Decimal(".25")
    assert not _query("SELECT id FROM import_extractions")


def test_supplied_conversations_retain_channel_evidence():
    teams = _sample(S1, "teams/CCC.json")[0]
    assert teams.locator == "/messages/0" and teams.metadata["message_id"] == "180036540000001"
    assert teams.source_time == datetime.fromisoformat("2027-01-19T13:30:00+00:00")
    call, = _sample(S2, "calls/0753_call_Fire_rescue_to_CCNO.txt")
    assert "Dirk Stevens" in call.metadata["attribution"]["caller"]
    assert call.metadata["attribution"]["logger"].startswith("Kim Vermeiren")
    assert call.metadata["summary_locator"].startswith("L8") and "CALL NOTE" in call.body
    briefing = _sample(S2, "transcripts/0800_transcript_Main_crisis_room.txt")[0]
    assert briefing.source_time is None and briefing.metadata["transcript_time"] is not None
    jabber = _sample(S3, "jabber/SYN_S3_CCP_CCI.txt")[0]
    assert jabber.locator.startswith("L2") and jabber.metadata["attribution"]["sender"]
    anomalous = next(r for r in _sample(S3, "teams/General.json") if r.metadata.get("message_id") == "180355044000017")
    assert anomalous.metadata["time_uncertainty"] == "source_event_clock_conflict"


@pytest.mark.parametrize(("scenario", "path", "kind"), [
    (S1, CHAT, "photo"), (S3, CHAT, "photo"),
    (S1, "email/1658_EXERCISE_Notification_Elia_multiple_grid.eml", "attachment"),
    (S2, "email/0932_EXERCISE_Press_release_09_30_restoration.eml", "inline_translation"),
    (S3, "email/1145_EXERCISE_TLP_AMBER_Elia_incident_report_.eml", "attachment"),
])
def test_audited_payloads_are_reported_unavailable(scenario, path, kind):
    records = _sample(scenario, path)
    metadata = [p for r in records for p in r.metadata.get("unavailable", [])]
    assert len(metadata) == 1 and metadata[0]["kind"] == kind and metadata[0]["reason"]


@pytest.mark.parametrize("message_id", ["180355044000017", "qa-other-id"])
@pytest.mark.parametrize(("clock", "body", "event_clock"), [
    ("11:14", "NCCN and CCB notified 11:18 by phone + mail.", "11:18"),
    ("11:19", "NCCN and CCB notified 11:18 by phone + mail.", None),
    ("11:14", "The response team arrived at 11:16.", "11:16"),
    ("11:14", "NCCN and CCB will be notified at 11:18.", None),
    ("11:14", "Were NCCN and CCB notified at 11:18?", None),
    ("11:14", "Yesterday the response team arrived at 17:00.", None),
    ("11:14", "The response team arrived yesterday at 17:00.", None),
    ("11:14", "The response team arrived at 17:00 yesterday.", None),
    ("11:14", "On 2027-02-24, the response team arrived at 17:00.", None),
    ("11:14", "The response team arrived at 11:18, but repairs will start later.", "11:18"),
    ("11:14", "The response team could be delayed, but it arrived at 11:18.", "11:18"),
    ("11:14", "Yesterday the team arrived at 17:00, but the road reopened today at 11:18.", "11:18"),
    ("11:14", "The response team arrived at 11:18, and repairs will start later.", "11:18"),
    ("11:14", "The response team arrived at 11:18 and repairs will start later.", "11:18"),
    ("11:14", "Repairs will start later and the response team arrived at 11:18.", "11:18"),
    ("11:14", "The response team will be notified and called at 11:18.", None),
    ("11:14", "The response team will be notified and  then called at 11:18.", None),
    ("11:14", "If the response team and the repair crew arrived at 11:18, call dispatch.", None),
])
def test_teams_availability_uses_reported_chronology(message_id, clock, body, event_clock):
    authored = f"2027-02-25T{clock}:00+01:00"
    raw = json.dumps({"messages": [{"id": message_id, "createdDateTime": authored, "body": {"content": body}}]}).encode()
    record, = parse_source(Path("renamed.json"), "teams", raw)
    assert record.source_time_text == authored
    assert record.source_time == datetime.fromisoformat(authored)
    if event_clock:
        assert record.metadata["time_uncertainty"] == "source_event_clock_conflict"
        assert record.metadata["reported_event_time_text"] == event_clock
        assert available(record) is None
    else:
        assert available(record) == record.source_time


@pytest.mark.parametrize("clock", ["09:30", "10:30"])
@pytest.mark.parametrize(("sections", "missing"), [
    ("", "NL/FR"),
    ("[NL]\nHerstel is bezig.\n", "FR"),
    ("[NL]\n[FR]\nLe rétablissement est en cours.\n", "NL"),
    ("NL: Herstel is bezig.\nFR: Le rétablissement est en cours.\n", None),
])
def test_email_accounts_for_promised_inline_translations(clock, sections, missing):
    body = (f"Press release {clock} (EN; NL/FR attached in mail body below).\n"
            f"technical failure.\n{sections}--\n[SYNTHETIC EXERCISE]\n")
    raw = ("Content-Type: text/plain; charset=utf-8\n\n" + body).encode()
    record, = parse_source(Path("renamed.eml"), "email", raw)
    assert [item["reference"] for item in record.metadata.get("unavailable", [])] == ([missing] if missing else [])


def test_openrouter_preflight_rejects_unknown_fee_and_pins_request(monkeypatch):
    model_id = "mistralai/ministral-14b-2512"
    provider = "mistral/zdr"
    model = import_model.OpenRouter("not-a-key", model_id, provider, 100)
    prices = {"prompt": ".000002", "completion": ".000003", "request": ".001", "unknown_fee": "1"}
    requests = []

    def gateway(_key, path, _error, payload=None):
        requests.append((path, payload))
        if path.startswith("models/"):
            return {"data": {"id": model_id, "architecture": {"input_modalities": ["text"], "output_modalities": ["text"]},
                             "endpoints": [{"tag": provider, "model_id": model_id, "context_length": 8000,
                                            "supported_parameters": ["max_tokens"], "pricing": prices}]}}
        return {"model": model_id, "usage": {"cost": Decimal(".002")},
                "choices": [{"finish_reason": "stop", "message": {"content": "[]"}}]}

    monkeypatch.setattr(import_model, "_request", gateway)
    messages = [{"role": "user", "content": "synthetic sample"}]
    with pytest.raises(ValueError, match="cannot bound"):
        model.complete(messages)
    assert [path for path, _ in requests] == [f"models/{model_id}/endpoints"]
    del prices["unknown_fee"]
    assert model.estimate(messages) == Decimal(".0173")
    assert model.complete(messages) == ("[]", Decimal(".002"))
    route = requests[-1][1]
    assert route["max_tokens"] == 100
    assert route["provider"] == {"only": [provider], "allow_fallbacks": False, "require_parameters": True,
                                  "max_price": {"prompt": "2.000000", "completion": "3.000000", "request": "0.001"}}
