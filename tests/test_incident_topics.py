import json
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text

from backend.app import main
from backend.app.incident_topic_projection import project_topics
from backend.import_dataset import (
    DATASET_ID,
    DEFAULT_ROOT,
    SCENARIOS,
    parse_dataset_source,
)

S1 = "SYN-2027-S1"
AUTH = {"Authorization": "Bearer topic-tests"}
FIXTURE = Path(__file__).with_name("fixtures") / "s1-held-out-topics.json"


def at(value, date=19):
    return datetime.fromisoformat(f"2027-01-{date}T{value}:00+00:00")


def report(body, reference, instant, subject):
    return {
        "kind": "occurrence", "name": "equipment_failure", "modality": "observed",
        "source_available_at": instant.isoformat(), "event_at": instant.isoformat(),
        "subject": subject, "resolved_subject_id": "station:test", "resolved_subject_type": "station",
        "occurrence_state": "active", "occurrence_reference": reference, "groupable": True,
        "citation": {"start": 0, "end": len(body), "locator": "/messages/0", "quote": body},
        "attribution": {"status": "resolved", "candidate_ids": ["contact:lead"]},
    }


@pytest.fixture
def scenario(client, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "topic-tests")
    config = (Path(__file__).resolve().parents[1] / "data/ontology/grid-v1.yaml").read_text()
    client.post("/api/configurations", json={"yaml": config}).raise_for_status()
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:test", "type": "station", "aliases": ["Alder Point", "AP switchyard"]},
        {"id": "contact:lead", "type": "contact", "aliases": ["Synthetic Lead"], "rosters": {S1: {}},
         "role": "Crisis Manager"},
    ]}).raise_for_status()

    def seed(record, *, original=None, extract=True):
        run = str(uuid4())
        body = record["body"]
        path = f"{SCENARIOS[S1]}/{record['path']}"
        locator = record["locator"]
        instant = original.source_time if original is not None else at(record["time"])
        source_time = instant.isoformat() if instant is not None else None
        known = at(record.get("known", record["time"]), 20)
        locator_record = {
            "locator": locator, "conversation": record["conversation"], "body": body,
            "source_time": source_time, "source_time_text": source_time,
            "metadata": {"attribution": {"sender": "Synthetic Lead"}},
        }
        digest = "a" * 64
        if original is not None:
            digest = sha256((DEFAULT_ROOT / path).read_bytes()).hexdigest()
            locator_record.update(source_time_text=original.source_time_text, metadata=original.metadata)
        payload = {
            "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [S1],
            "config_version": "grid-v1", "model_version": "fixture",
            "scenario_id": S1, "path": path, "channel": record["path"].split("/")[0], "error": None, "sha256": digest,
            "records": [locator_record],
        }
        response = client.post("/api/source-evidence", headers=AUTH, json=payload)
        assert response.is_success, response.text
        registered = response.json()
        record_id, = registered["record_ids"]
        if extract:
            prepared = client.get(f"/api/source-evidence/{record_id}/extraction", headers=AUTH,
                                  params={"run_id": run}).raise_for_status().json()
            client.post("/api/claims", headers=AUTH, json={"source_extraction": {
                "run_id": run, "record_id": record_id, "context_ids": [],
                "interpretation_key": prepared["interpretation_key"], "output": "[]",
                "max_charge_usd": "0", "charged_usd": "0", "error": None,
            }}).raise_for_status()
        with main.database().begin() as conn:
            conn.execute(text("UPDATE import_records SET imported_at = :known WHERE id = :id"),
                         {"known": known, "id": record_id})
            extraction = conn.execute(text("""
                UPDATE import_extractions SET imported_at = :known WHERE record_id = :id RETURNING id
            """), {"known": known, "id": record_id}).scalar_one_or_none()
            if "incident" in record:
                interpretation = report(body, record["incident"], instant, "Alder Point")
                interpretation["citation"]["locator"] = locator
                conn.execute(text("""
                    INSERT INTO import_candidates (extraction_id, ordinal, candidate_json, interpretation)
                    VALUES (:extraction, 0, '{}', CAST(:interpretation AS jsonb))
                """), {"extraction": extraction, "interpretation": json.dumps(interpretation)})
        return registered["projection_id"], record_id

    return seed


class RecordedModel:
    version = "recorded-test-model"

    def __init__(self, respond):
        self.respond = respond
        self.calls = []

    def estimate(self, messages):
        return Decimal("0.001")

    def complete(self, messages):
        request = json.loads(messages[-1]["content"])
        self.calls.append(request)
        return json.dumps(self.respond(request)), Decimal(0)


def test_held_out_topic_replay_uses_source_and_entity_context(client, scenario):
    fixture = json.loads(FIXTURE.read_text())
    ids = {item["key"]: scenario(item) for item in fixture["records"]}
    projection_id = ids["opening"][0]
    by_body = {item["body"]: item["key"] for item in fixture["records"]}
    topic_ids = {}

    def respond(request):
        key = by_body[request["record"]["text"]]
        incidents = request["incidents"]
        if not incidents:
            return []
        candidate = next((item for item in incidents if item["reference"] == "case-a"), None)
        if key == "other-opening":
            candidate = next(item for item in incidents if item["reference"] == "case-b")
        incident_id = candidate["id"]
        prior = {item["title"]: item for item in candidate["topics"]}

        def passage(quote, title, field, *, clarify=None):
            old = prior.get(title)
            if old:
                topic_ids[title] = old["id"]
            refs = [order for order in ("P-602", "P-817") if order in quote]
            return {"quote": quote, "incident_id": incident_id, "topic_id": old["id"] if old else None,
                    "title": title, "state_key": field, "references": refs, "reason": "Same cited operational question",
                    "clarifies": clarify or []}

        match key:
            case "opening":
                return [passage(request["record"]["text"], "Alder Point operating state", "switching")]
            case "other-opening":
                return [passage(request["record"]["text"], "Parallel maintenance case", "work")]
            case "request":
                return [passage(request["record"]["text"], "Order P-602", "delivery")]
            case "follow-up":
                return [passage(request["record"]["text"], "Order P-602", "delivery")]
            case "dual":
                return [passage("Delivery confirmed.", "Order P-602", "delivery"),
                        passage("Alder Point's transfer relay stays isolated.", "Alder Point operating state", "switching")]
            case "second-order":
                return [passage(request["record"]["text"], "Order P-817", "delivery")]
            case "alias":
                return [passage(request["record"]["text"], "Alder Point operating state", "switching")]
            case "shared-ambiguous":
                return [passage(request["record"]["text"], "Alder Point operating state", "switching")]
            case "ambiguous":
                return [{"quote": request["record"]["text"], "reason": "Several pending orders"}]
            case "clarification":
                unresolved = next(item for item in request["unresolved"] if item["record_id"] == ids["ambiguous"][1])
                return [passage(request["record"]["text"], "Order P-817", "delivery", clarify=[{
                    "id": unresolved["id"], "quote": unresolved["quote"],
                }])]
        raise AssertionError(key)

    model = RecordedModel(respond)
    project_topics(main.database(), S1, projection_id, model, Decimal(1), at("23:00", 20))
    assert project_topics(main.database(), S1, projection_id, model, Decimal(1), at("23:00", 20))["processed"] == 0
    scope = {"scenario_id": S1, "projection_id": projection_id}
    clocks = {"valid_at": at("15:00").isoformat(), "known_at": at("15:00", 20).isoformat()}
    index = "/api/incident-topic-incidents"
    assert client.get(index, params={**scope, **clocks}).status_code == 401
    incidents = client.get(index, params={**scope, **clocks}, headers=AUTH).raise_for_status().json()["incidents"]
    assert incidents[0]["trigger"]["path"].startswith(SCENARIOS[S1])
    by_ref = {item["reference"]: item["id"] for item in incidents}
    route = f"/api/incidents/{by_ref['case-a']}/topics"
    assert client.get(route, params={**scope, **clocks}).status_code == 401

    def snapshot(route=route, **changes):
        return client.get(route, params={**scope, **clocks, **changes}, headers=AUTH).raise_for_status().json()

    full = snapshot(known_at=at("16:15", 20).isoformat())
    assert full == snapshot(known_at=at("16:15", 20).isoformat())
    topics = {item["title"]: item for item in full["topics"]}
    assert {title: [passage["quote"] for passage in topic["evidence"]]
            for title, topic in topics.items()} == fixture["expected_evidence"]
    assert topics["Order P-602"]["id"] == topic_ids["Order P-602"]
    assert topics["Alder Point operating state"]["id"] == topic_ids["Alder Point operating state"]
    other = snapshot(f"/api/incidents/{by_ref['case-b']}/topics")
    assert [topic["title"] for topic in other["topics"]] == ["Parallel maintenance case"]

    historical = {item["title"]: item for item in snapshot()["topics"]}
    assert historical["Order P-817"]["id"] == topics["Order P-817"]["id"]
    assert [item["quote"] for item in historical["Order P-817"]["evidence"]] == [fixture["expected_evidence"]["Order P-817"][0]]
    rewind = snapshot(valid_at=at("13:12").isoformat(), known_at=at("16:15", 20).isoformat())
    earlier_order = next(item for item in rewind["topics"] if item["title"] == "Order P-817")
    assert earlier_order["evidence"] == historical["Order P-817"]["evidence"]
    assert [item["title"] for item in snapshot(valid_at=at("13:01").isoformat())["topics"]] == ["Alder Point operating state"]

    delivery = next(item for item in topics["Order P-602"]["evidence"] if item["quote"] == "Delivery confirmed.")
    source = f"{route}/{topics['Order P-602']['id']}/sources/{delivery['id']}"
    assert client.get(source, params={**scope, **clocks}).status_code == 401
    result = snapshot(source)
    assert result["source"]["quote"] == "Delivery confirmed."
    assert result["source"]["locator"] == "/messages/3"
    assert result["source"]["reporter"] == "Synthetic Lead"
    assert result["source"]["record_id"] == ids["dual"][1]
    assert result["source"]["start"] == 0 and result["source"]["end"] == 19
    assert client.get(source.replace(by_ref["case-a"], by_ref["case-b"]), params={**scope, **clocks},
                      headers=AUTH).status_code == 404
    assert client.get(source, params={**scope, **clocks, "valid_at": at("13:01").isoformat()},
                      headers=AUTH).status_code == 404

    audit = snapshot("/api/incident-topic-decisions")["decisions"]
    fragment = next(item for item in audit if item["source"]["record_id"] == ids["ambiguous"][1])
    assert fragment["outcome"] == "unresolved"
    shared = next(item for item in audit if item["source"]["record_id"] == ids["shared-ambiguous"][1])
    assert shared["outcome"] == "unresolved" and shared["reason"] == "ambiguous_or_unverified_incident"
    later = snapshot("/api/incident-topic-decisions", known_at=at("16:15", 20).isoformat())["decisions"]
    assert any(item["outcome"] == "clarified" and item["source"]["record_id"] == ids["ambiguous"][1] for item in later)
    requests = {by_body[item["record"]["text"]]: item for item in model.calls}
    dual_candidates = requests["dual"]["incidents"][0]["topics"]
    assert "source_history" in next(x for x in dual_candidates if x["title"] == "Order P-602")["retrieved_by"]
    alias_candidates = requests["alias"]["incidents"][0]["topics"]
    assert "reference" in next(x for x in alias_candidates if x["title"] == "Alder Point operating state")["retrieved_by"]


def test_reviewed_offshore_passages_keep_forecast_measurement_and_recovery_distinct(client, scenario):
    review_file = Path(__file__).with_name("fixtures") / "s1-incident-report-review.json"
    review = json.loads(review_file.read_text())
    indexed = {item["key"]: item for item in review["reports"]}
    expectation = review["topic_expectations"]["offshore_generation_loss"]
    quotes = {}
    registered = {}
    for key in expectation["passages"]:
        item = indexed[key]
        path = DEFAULT_ROOT / SCENARIOS[S1] / item["file"]
        channel = item["file"].split("/")[0]
        record = next(record for record in parse_dataset_source(DEFAULT_ROOT, path, channel, path.read_bytes())
                      if record.locator == item["locator"])
        assert record.body.count(item["quote"]) == 1
        # The pinned control-room workbook registers before conversational extraction reaches the forecast.
        known = "12:01" if channel == "logging" else record.source_time.strftime("%H:%M")
        projection_id, identifier = scenario({
            "path": item["file"], "locator": record.locator, "body": record.body,
            "conversation": record.conversation, "time": known, "known": known,
        }, original=record, extract=channel != "logging")
        quotes[record.body] = key, item["quote"]
        registered[key] = identifier

    def respond(request):
        key, quote = quotes[request["record"]["text"]]
        incident, = request["incidents"]
        previous = incident["topics"]
        return [{
            "quote": quote, "incident_id": incident["id"], "topic_id": previous[0]["id"] if previous else None,
            "title": "Offshore generation loss", "state_key": expectation["passages"][key],
            "reason": "The source follows the same offshore generation loss",
        }]

    result = project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("23:00", 20))
    assert result["complete"] is True
    assert result["processed"] == 4
    params = {"scenario_id": S1, "projection_id": projection_id, "known_at": at("23:00", 20).isoformat()}
    incidents = client.get("/api/incidents", params={**params, "valid_at": at("19:30").isoformat()},
                           headers=AUTH).raise_for_status().json()["incidents"]
    incident, = incidents
    assert incident["trigger"]["evidence"]["record_id"] == registered["offshore_confirmed"]
    assert incident["title"] == "Offshore generation loss"
    route = f"/api/incidents/{incident['id']}/topics"

    def replay(instant):
        response = client.get(route, params={**params, "valid_at": at(instant).isoformat()}, headers=AUTH)
        assert response.is_success, response.text
        topic, = response.json()["topics"]
        return topic

    assert client.get(route, params={**params, "valid_at": at("13:49").isoformat()}, headers=AUTH).status_code == 404
    before = replay("13:59")
    after = replay("14:10")
    restored = replay("18:30")
    assert before["id"] == after["id"] == restored["id"]
    assert replay("13:59") == before
    for at_cutoff, topic in [("before_correction", before), ("after_correction", after), ("after_recovery", restored)]:
        expected = expectation["checkpoints"][at_cutoff]
        assert [item["record_id"] for item in topic["evidence"]] == [registered[key] for key in expected]
    assert before["summary"][0]["source_id"] == before["evidence"][1]["id"]
    assert "1.9 GW" in after["summary"][0]["text"]
    assert after["summary"][0]["source_id"] == after["evidence"][-1]["id"]
    assert restored["summary"][0]["key"] == "recovery"
    assert restored["evidence"][1]["record_locator"] == indexed["offshore_confirmed"]["locator"]
    assert restored["evidence"][1]["role"] == "CCP"


def test_replay_claim_corrections_and_disputes_stay_traceable(client, scenario):
    texts = [
        "Case A: Alder Point relay failed and switching is blocked.",
        "Alder Point relay is out of service.",
        "Alder Point relay is back in service.",
        "Correction: Alder Point relay remains isolated.",
    ]
    first_claim = None
    ids = []
    for index, body in enumerate(texts):
        instant = f"13:0{index}"
        projection_id, identifier = scenario({
            "path": "teams/operations.json", "conversation": "Operations", "locator": f"/messages/{index}",
            "time": instant, "body": body, **({"incident": "case-a"} if index == 0 else {}),
        })
        if index == 0:
            continue
        value = "in_service" if index == 2 else "out_of_service"
        payload = {
            "scenario_id": S1, "projection_id": projection_id, "config_version": "grid-v1",
            "subject_ref": "station:test", "property": "operating_status", "value": value,
            "source_id": "lead" if index != 2 else "peer", "observed_at": at(instant).isoformat(),
            "recorded_at": at(instant, 20).isoformat(),
            "provenance": {"citation": {"record_id": identifier, "quote": body, "start": 0, "end": len(body)}},
            **({"corrects_claim_id": first_claim} if index == 3 else {}),
        }
        response = client.post("/api/claims", json=payload)
        assert response.is_success, response.text
        ids.append(response.json()["claim"]["id"])
        first_claim = first_claim or ids[-1]

    def respond(request):
        incident, = request["incidents"]
        return [{
            "quote": request["record"]["text"], "incident_id": incident["id"],
            "topic_id": incident["topics"][0]["id"] if incident["topics"] else None,
            "title": "Relay remains isolated" if request["record"]["text"] == texts[-1] else "Relay status",
            "state_key": "availability", "reason": "Same relay and operating state",
        }]

    model = RecordedModel(respond)
    scope = {"scenario_id": S1, "projection_id": projection_id, "known_at": at("23:00", 20).isoformat()}
    incomplete = project_topics(main.database(), S1, projection_id, model, Decimal(0), at("23:00", 20))
    assert incomplete["complete"] is False and model.calls == []
    project_topics(main.database(), S1, projection_id, model, Decimal(1), at("23:00", 20))
    incidents = client.get("/api/incidents", params={**scope, "valid_at": at("14:00").isoformat()},
                           headers=AUTH).raise_for_status().json()["incidents"]
    route = f"/api/incidents/{incidents[0]['id']}/topics"

    def read(instant):
        data = client.get(route, params={**scope, "valid_at": at(instant).isoformat()},
                          headers=AUTH).raise_for_status().json()
        topic, = data["topics"]
        return topic

    before = read("13:01")
    disputed = read("13:02")
    corrected = read("13:03")
    assert before["summary"][0]["claim_ids"] == [ids[0]]
    assert disputed["status"] == "disputed"
    assert {tuple(report["claim_ids"]) for report in disputed["evidence"] if report["status"] == "disputed"} == {
        (ids[0],), (ids[1],),
    }
    assert corrected["summary"][0]["claim_ids"] == [ids[2]]
    assert corrected["summary"][0]["text"] == texts[-1]
    assert corrected["id"] == before["id"] and corrected["title"] != before["title"]
    assert corrected["evidence"][1]["status"] == "superseded"
    assert corrected["evidence"][1]["quote"] == texts[1]
    assert before == read("13:01")


def test_empty_incident_and_new_discussion_without_object_or_conversation_match(client, scenario):
    projection_id, _ = scenario({
        "path": "teams/operations.json", "conversation": "Operations", "locator": "/messages/0",
        "time": "13:00", "body": "Case A: Alder Point relay failed and switching is blocked.", "incident": "case-a",
    })
    scenario({
        "path": "teams/resources.json", "conversation": "Resources", "locator": "/messages/0",
        "time": "13:04", "body": "Case A: Please reserve two shelter vans for the field crew.",
    })

    def respond(request):
        if request["record"]["path"].endswith("operations.json"):
            return []
        incident, = request["incidents"]
        assert incident["topics"] == []
        return [{
            "quote": request["record"]["text"], "incident_id": incident["id"], "topic_id": None,
            "title": "Shelter vans", "state_key": "request", "reason": "The request names Case A",
        }]

    scope = {"scenario_id": S1, "projection_id": projection_id, "known_at": at("23:00", 20).isoformat()}
    early = {**scope, "valid_at": at("13:02").isoformat()}
    incidents = client.get("/api/incident-topic-incidents", headers=AUTH, params=early).raise_for_status().json()
    incident, = incidents["incidents"]
    route = f"/api/incidents/{incident['id']}/topics"
    assert client.get(route, params=early, headers=AUTH).raise_for_status().json()["projection_ready"] is False
    result = project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("23:00", 20))
    assert result["complete"] is True
    empty = client.get(route, params=early, headers=AUTH).raise_for_status().json()
    assert empty["projection_ready"] is True and empty["topics"] == []
    latest = client.get(route, params={**scope, "valid_at": at("13:04").isoformat()},
                        headers=AUTH).raise_for_status().json()
    topic, = latest["topics"]
    assert topic["title"] == "Shelter vans" and topic["status"] == "unconfirmed"
