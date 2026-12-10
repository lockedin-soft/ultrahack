import json
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text

from backend.app import incident_topic_projection, main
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
            "config_version": "grid-v1", "model_version": record.get("model_version", "fixture"),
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
                UPDATE import_extractions SET imported_at = :known
                WHERE run_id = :run AND record_id = :id RETURNING id
            """), {"known": known, "run": run, "id": record_id}).scalar_one_or_none()
            if "incident" in record:
                interpretation = report(body, record["incident"], instant, "Alder Point")
                quote = record.get("incident_quote", body)
                start = body.index(quote)
                interpretation["citation"].update(quote=quote, start=start, end=start + len(quote), locator=locator)
                conn.execute(text("""
                    INSERT INTO import_candidates (extraction_id, ordinal, candidate_json, interpretation)
                    VALUES (:extraction, 0, '{}', CAST(:interpretation AS jsonb))
                """), {"extraction": extraction, "interpretation": json.dumps(interpretation)})
        return registered["projection_id"], record_id

    return seed


class RecordedModel:
    version = "recorded-test-model"

    def __init__(self, respond, *, charge=Decimal(0)):
        self.respond = respond
        self.calls = []
        self.charge = charge

    def estimate(self, messages):
        return Decimal("0.001")

    def complete(self, messages):
        request = json.loads(messages[-1]["content"])
        self.calls.append(request)
        return json.dumps(self.respond(request)), self.charge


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


def _reviewed_offshore_inputs():
    review_file = Path(__file__).with_name("fixtures") / "s1-incident-report-review.json"
    review = json.loads(review_file.read_text())
    indexed = {item["key"]: item for item in review["reports"]}
    expectation = review["topic_expectations"]["offshore_generation_loss"]
    inputs = {}
    for key in expectation["passages"]:
        item = indexed[key]
        path = DEFAULT_ROOT / SCENARIOS[S1] / item["file"]
        channel = item["file"].split("/")[0]
        record = next(record for record in parse_dataset_source(DEFAULT_ROOT, path, channel, path.read_bytes())
                      if record.locator == item["locator"])
        assert record.body.count(item["quote"]) == 1
        # The pinned control-room workbook registers before conversational extraction reaches the forecast.
        known = "12:01" if channel == "logging" else record.source_time.strftime("%H:%M")
        inputs[key] = item, record, known
    return expectation, inputs


def _seed_offshore_report(scenario, source, *, model_version="fixture", extract=True):
    item, record, known = source
    return scenario({
        "path": item["file"], "locator": record.locator, "body": record.body,
        "conversation": record.conversation, "time": known, "known": known, "model_version": model_version,
    }, original=record, extract=extract)


def _offshore_model(expectation, inputs):
    quotes = {record.body: (key, item["quote"]) for key, (item, record, _) in inputs.items()}

    def respond(request):
        key, quote = quotes[request["record"]["text"]]
        incident, = request["incidents"]
        previous = incident["topics"]
        return [{
            "quote": quote, "incident_id": incident["id"], "topic_id": previous[0]["id"] if previous else None,
            "title": "Offshore generation loss", "state_key": expectation["passages"][key],
            "reason": "The source follows the same offshore generation loss",
        }]
    return RecordedModel(respond)


def test_reviewed_offshore_passages_keep_forecast_measurement_and_recovery_distinct(client, scenario):
    expectation, inputs = _reviewed_offshore_inputs()
    registered = {}
    for key, source in inputs.items():
        projection_id, identifier = _seed_offshore_report(scenario, source, extract=key != "offshore_confirmed")
        registered[key] = identifier
    result = project_topics(main.database(), S1, projection_id, _offshore_model(expectation, inputs),
                            Decimal(1), at("23:00", 20))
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
    assert restored["evidence"][1]["record_locator"] == inputs["offshore_confirmed"][0]["locator"]
    assert restored["evidence"][1]["role"] == "CCP"


@pytest.mark.parametrize("incremental_method", ["incremental", "previous-head"])
def test_backfilled_offshore_opening_matches_clean_replay(client, scenario, monkeypatch, incremental_method):
    expectation, inputs = _reviewed_offshore_inputs()
    forecast, opening, correction = ("offshore_forecast", "offshore_confirmed", "offshore_correction")
    engine = main.database()
    budget = Decimal(1)
    horizon = at("21:00", 20)
    cutoffs = [
        ("13:49", "21:00"), ("15:00", "12:00"), ("15:00", "13:24"), ("13:50", "13:25"),
        ("14:04", "21:00"), ("15:00", "14:04"), ("14:05", "14:05"), ("15:00", "21:00"),
    ]

    def run(method):
        def seed(key):
            return _seed_offshore_report(scenario, inputs[key], model_version=method)

        model = _offshore_model(expectation, inputs)
        projection_id, forecast_id = seed(forecast)
        scope = {"scenario_id": S1, "projection_id": projection_id}
        if method != "clean":
            initial = project_topics(engine, S1, projection_id, model, budget, at("13:30", 20))
            assert initial["complete"] is True and initial["processed"] == 1
            audit = _at_cutoffs(client, "/api/incident-topic-decisions", scope, known="13:30").json()["decisions"]
            decision, = audit
            assert decision["source"]["record_id"] == forecast_id
            assert decision["outcome"] == "unresolved" and not model.calls
        _, opening_id = seed(opening)
        _, correction_id = seed(correction)
        incidents = _at_cutoffs(client, "/api/incident-topic-incidents", scope).raise_for_status().json()["incidents"]
        incident, = incidents
        assert incident["trigger"]["record_id"] == opening_id
        route = f"/api/incidents/{incident['id']}/topics"
        if method == "previous-head":
            # Reproduce the old saved projection with all receipts consumed and the forecast unresolved.
            with monkeypatch.context() as previous:
                previous.setattr(incident_topic_projection, "_changed_opening_cutoffs", lambda *_: {})
                assert project_topics(engine, S1, projection_id, model, budget, horizon)["processed"] == 2
            assert [call["record"]["text"] for call in model.calls] == [inputs[key][1].body for key in (opening, correction)]
            model.calls.pop()  # The earlier opening is retained, and the correction is replayed.
            status = _at_cutoffs(client, route, scope).raise_for_status().json()
            assert status["projection_status"] == "partial"
        elif method == "incremental":
            with pytest.raises(ValueError, match="Recovery requires --known-at"):
                project_topics(engine, S1, projection_id, model, budget, at("12:45", 20))
        completed = project_topics(engine, S1, projection_id, model, budget, horizon)
        assert completed["complete"] is True
        assert completed["processed"] == (2 if method == "previous-head" else 3)
        assert project_topics(engine, S1, projection_id, model, budget, horizon)["processed"] == 0
        snapshots = {}
        for valid, known in cutoffs:
            response = _at_cutoffs(client, route, scope, valid=valid, known=known)
            if (valid, known) in cutoffs[:2]:
                assert response.status_code == 404
                continue
            snapshot = response.raise_for_status().json()
            assert snapshot["projection_ready"] is True
            snapshots[(valid, known)] = snapshot["topics"]
        topic, = snapshots[("15:00", "21:00")]
        assert [item["record_id"] for item in topic["evidence"]] == [forecast_id, opening_id, correction_id]
        source_id = topic["evidence"][0]["id"]
        source_route = f"{route}/{topic['id']}/sources/{source_id}"
        assert _at_cutoffs(client, source_route, scope, valid="13:49").status_code == 404
        assert _at_cutoffs(client, source_route, scope, known="13:24").status_code == 404
        source = _at_cutoffs(client, source_route, scope, valid="13:50", known="13:25").json()["source"]
        assert source["association_valid_at"] == "2027-01-19T13:50:00Z"
        assert source["association_known_at"] == "2027-01-20T13:25:00Z"
        assert source["quote"] == inputs[forecast][0]["quote"]
        assert _at_cutoffs(client, route, scope, valid="14:04").json()["topics"] == snapshots[("14:04", "21:00")]
        return snapshots, model.calls

    clean, clean_calls = run("clean")
    incremental, incremental_calls = run(incremental_method)
    assert incremental == clean and incremental_calls == clean_calls
    for cutoff, keys in {
        ("15:00", "13:24"): [opening],
        ("13:50", "13:25"): [forecast, opening],
        ("14:04", "21:00"): [forecast, opening],
        ("15:00", "14:04"): [forecast, opening],
        ("14:05", "14:05"): [forecast, opening, correction],
    }.items():
        topic, = incremental[cutoff]
        assert [item["quote"] for item in topic["evidence"]] == [inputs[key][0]["quote"] for key in keys]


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


def _seed_message(scenario, index, instant, body, **fields):
    return scenario({
        "path": "teams/regression.json", "conversation": "Operations", "locator": f"/messages/{index}",
        "body": body, "time": instant, **fields,
    })


def _relay_proposal(request, *, title="Relay status"):
    incident, = request["incidents"]
    return {
        "quote": request["record"]["text"], "incident_id": incident["id"], "title": title,
        "topic_id": incident["topics"][0]["id"] if incident["topics"] else None,
        "state_key": "availability", "reason": "Same operating question",
    }


def _incident_route(client, projection_id, *, ref="case-a"):
    scope = {"scenario_id": S1, "projection_id": projection_id}
    params = {**scope, "valid_at": at("15:00").isoformat(), "known_at": at("21:00", 20).isoformat()}
    data = client.get("/api/incident-topic-incidents", headers=AUTH, params=params).raise_for_status().json()
    incident = next(item for item in data["incidents"] if item["reference"] == ref)
    return scope, f"/api/incidents/{incident['id']}/topics"


def _at_cutoffs(client, route, scope, valid="15:00", known="21:00"):
    return client.get(route, headers=AUTH, params={
        **scope, "valid_at": at(valid).isoformat(), "known_at": at(known, 20).isoformat(),
    })


@pytest.mark.parametrize("overlapping", [False, True])
def test_late_incident_ambiguity_withdraws_passage_until_rewind(client, scenario, overlapping):
    opening = "Case A: Alder Point transfer relay failed."
    later = "Alder Point transfer relay remains isolated."
    incident_quote = f"Dispatch reports {later}" if overlapping else later
    topic_quote = f"{later} Repairs continue." if overlapping else later
    body = f"{incident_quote} Repairs continue." if overlapping else later
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    _, report_id = _seed_message(scenario, 1, "13:10", body, incident=None, incident_quote=incident_quote)
    model = RecordedModel(lambda request: [{**_relay_proposal(request),
                                            "quote": topic_quote if request["record"]["text"] == body else opening}])
    project_topics(main.database(), S1, projection_id, model, Decimal(1), at("13:15", 20))
    scope, route = _incident_route(client, projection_id)
    before, = _at_cutoffs(client, route, scope, known="13:15").json()["topics"]
    assert before["summary"][0]["text"] == topic_quote
    evidence = next(item for item in before["evidence"] if item["record_id"] == report_id)
    assert evidence["status"] == "confirmed"

    _seed_message(scenario, 2, "13:05", "Case B: Alder Point pump failed.", incident="case-b", known="14:00")
    after, = _at_cutoffs(client, route, scope).json()["topics"]
    assert after["summary"][0]["text"] == opening
    assert {item["record_id"] for item in after["evidence"]} == {before["evidence"][0]["record_id"]}
    source_route = f"{route}/{before['id']}/sources/{evidence['id']}"
    assert _at_cutoffs(client, source_route, scope).status_code == 404
    assert _at_cutoffs(client, source_route, scope, known="13:15").json()["source"]["quote"] == topic_quote
    audit = _at_cutoffs(client, "/api/incident-topic-decisions", scope).json()
    decision = next(item for item in audit["decisions"] if item["source"]["record_id"] == report_id)
    assert decision["outcome"] == "unresolved" and decision["reason"] == "multiple_active_incidents"
    assert decision["previous_topic_id"] == before["id"]
    assert _at_cutoffs(client, route, scope, known="13:15").json()["topics"] == [before]


def test_projection_cli_accepts_pinned_full_azure_route(client, scenario, monkeypatch, capsys):
    import sys

    from backend import project_incident_topics
    from backend.app import import_model
    from backend.app.import_tool import FULL_MODEL, PROVIDER

    opening = "Case A: Alder Point transfer relay failed."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    monkeypatch.setenv("OPENROUTER_API_KEY", "fixture-key")
    monkeypatch.setenv("OPENROUTER_MODEL", FULL_MODEL)
    monkeypatch.setenv("OPENROUTER_PROVIDER", PROVIDER)
    monkeypatch.setenv("OPENROUTER_MAX_OUTPUT_TOKENS", "4096")
    monkeypatch.setattr(sys, "argv", ["project_incident_topics", "--projection", projection_id,
                                    "--known-at", at("21:00", 20).isoformat(), "--budget-usd", "6"])
    endpoint = {
        "tag": PROVIDER, "model_id": FULL_MODEL, "context_length": 1050000, "max_completion_tokens": 128000,
        "safety_retention": False, "supported_parameters": [
            "reasoning", "tools", "tool_choice", "max_completion_tokens", "structured_outputs",
        ],
        "pricing": {"prompt": ".0000025", "completion": ".000015", "overrides": [
            {"min_prompt_tokens": 272000, "prompt": ".000005", "completion": ".0000225"},
            {"min_prompt_tokens": 750000, "completion": ".000025", "request": ".003"},
        ]},
    }
    completions = []

    def gateway(_key, path, _error, payload=None):
        if path == "endpoints/zdr":
            return {"data": [endpoint]}
        if payload is None:
            return {"data": {"id": FULL_MODEL, "architecture": {
                "input_modalities": ["text"], "output_modalities": ["text"],
            }, "endpoints": [endpoint]}}
        completions.append(payload)
        request = json.loads(payload["messages"][-1]["content"])
        tool = payload["tools"][0]["function"]
        assert tool["name"] == "propose_incident_topics" and tool["strict"] is True
        assert payload["tool_choice"]["function"]["name"] == tool["name"]
        assert payload["max_completion_tokens"] == 4096 and "max_tokens" not in payload
        assert payload["provider"]["zdr"] and payload["provider"]["data_collection"] == "deny"
        assert payload["reasoning"] == {"effort": "none"} and not payload["provider"]["allow_fallbacks"]
        proposal = {**_relay_proposal(request), "references": [], "clarifies": []}
        return {"model": FULL_MODEL, "provider": "Azure", "usage": {"cost": ".0025", "completion_tokens": 45},
                "choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [{"type": "function",
                    "function": {"name": tool["name"], "arguments": json.dumps({"passages": [proposal]})}}]}}]}

    monkeypatch.setattr(import_model, "_request", gateway)
    project_incident_topics.main()
    result = json.loads(capsys.readouterr().out)
    assert result["complete"] is True and result["processed"] == 1
    assert Decimal(result["charged_usd"]) == Decimal(".0025") and len(completions) == 1
    scope, route = _incident_route(client, projection_id)
    topic, = _at_cutoffs(client, route, scope).json()["topics"]
    assert topic["summary"][0]["text"] == opening


def test_exact_order_reference_survives_location_candidate_cap(client, scenario):
    projection_id, _ = _seed_message(scenario, 0, "13:00", "Case A: Alder Point relay failed.", incident="case-a")
    for number in range(1, 10):
        _seed_message(scenario, number, f"13:0{number}", f"Alder Point: order P-60{number} was placed.")
    _seed_message(scenario, 10, "13:10", "Alder Point: order P-601 was delivered.")

    def respond(request):
        quote = request["record"]["text"]
        incident, = request["incidents"]
        if "relay failed" in quote:
            return []
        identifier = quote.split("order ")[1].split()[0]
        if "delivered" not in quote:
            return [{**_relay_proposal(request, title=identifier), "topic_id": None, "references": [identifier]}]
        candidates = incident["topics"]
        assert len(candidates) == 8
        assert candidates[0]["title"] == "P-601"
        assert "exact_reference" in candidates[0]["retrieved_by"]
        return [{**_relay_proposal(request, title=identifier), "references": [identifier]}]

    project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("21:00", 20))
    scope, route = _incident_route(client, projection_id)
    topics = _at_cutoffs(client, route, scope).json()["topics"]
    assert len(topics) == 9
    order = next(item for item in topics if item["title"] == "P-601")
    assert len(order["evidence"]) == 2 and "delivered" in order["summary"][0]["text"]


def _seed_relay_claim(client, projection_id, record_id, quote, instant, value, **fields):
    response = client.post("/api/claims", json={
        "scenario_id": S1, "projection_id": projection_id, "config_version": "grid-v1",
        "subject_ref": "station:test", "property": "operating_status", "value": value,
        "source_id": "lead", "observed_at": at(instant).isoformat(), "recorded_at": at(instant, 20).isoformat(),
        "provenance": {"citation": {"record_id": record_id, "quote": quote, "start": 0, "end": len(quote)}},
        **fields,
    })
    assert response.is_success, response.text
    return response.json()["claim"]["id"]


def test_unlinked_correction_invalidates_state_at_both_cutoffs(client, scenario):
    opening = "Case A: Alder Point relay failed and switching is blocked."
    old = "Alder Point relay is out of service."
    correction = "Correction: Alder Point relay is in service."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    _, old_id = _seed_message(scenario, 1, "13:01", old)
    _, correction_id = _seed_message(scenario, 2, "13:02", correction)
    claim_id = _seed_relay_claim(client, projection_id, old_id, old, "13:01", "out_of_service")
    _seed_relay_claim(client, projection_id, correction_id, correction, "13:02", "in_service",
                      corrects_claim_id=claim_id)

    def respond(request):
        if request["record"]["text"] == correction:
            return [{"quote": correction, "reason": "Unresolved topic membership"}]
        return [_relay_proposal(request)]

    project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("21:00", 20))
    scope, route = _incident_route(client, projection_id)
    for clocks in ({"valid": "13:01"}, {"known": "13:01"}):
        before, = _at_cutoffs(client, route, scope, **clocks).json()["topics"]
        assert before["summary"][0]["text"] == old
    after, = _at_cutoffs(client, route, scope).json()["topics"]
    assert after["summary"][0]["text"] == opening
    assert {item["quote"]: item["status"] for item in after["evidence"]} == {
        opening: "confirmed", old: "superseded",
    }


def test_retracted_claim_cannot_supply_title(client, scenario):
    opening = "Case A: Alder Point relay failed and switching is blocked."
    restoration = "Alder Point relay is back in service."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    _, record_id = _seed_message(scenario, 1, "13:01", restoration)
    claim = _seed_relay_claim(client, projection_id, record_id, restoration, "13:01", "in_service")
    model = RecordedModel(lambda request: [_relay_proposal(
        request, title="Relay restored" if request["record"]["text"] == restoration else "Relay status",
    )])
    project_topics(main.database(), S1, projection_id, model, Decimal(1), at("21:00", 20))
    with main.database().begin() as conn:
        conn.execute(text("UPDATE claims SET retracted_at = :at WHERE id = :id"), {"at": at("13:05", 20), "id": claim})
    scope, route = _incident_route(client, projection_id)
    before, = _at_cutoffs(client, route, scope, known="13:04").json()["topics"]
    after, = _at_cutoffs(client, route, scope).json()["topics"]
    assert before["title"] == "Relay restored" and before["summary"][0]["text"] == restoration
    assert after["id"] == before["id"] and after["title"] == "Relay status"
    assert after["summary"][0]["text"] == opening and after["evidence"][-1]["status"] == "retracted"


def test_partial_projection_checks_both_cutoffs_and_resumes(client, scenario):
    projection_id, _ = _seed_message(scenario, 0, "13:00", "Case A: Alder Point relay failed.", incident="case-a")
    _seed_message(scenario, 1, "13:05", "Alder Point relay was tested.", known="14:00")

    class ChargedModel(RecordedModel):
        def complete(self, messages):
            output, _ = super().complete(messages)
            return output, Decimal(".001")

    model = ChargedModel(lambda request: [_relay_proposal(request)])
    scope, route = _incident_route(client, projection_id)
    initial = _at_cutoffs(client, route, scope).json()
    assert initial["projection_ready"] is False
    partial = project_topics(main.database(), S1, projection_id, model, Decimal(".001"), at("21:00", 20))
    assert partial["processed"] == 1 and partial["complete"] is False
    incomplete = _at_cutoffs(client, route, scope).json()
    assert incomplete["projection_ready"] is False and incomplete["projection_status"] == "partial"
    assert _at_cutoffs(client, route, scope, valid="13:04").json()["projection_ready"] is True
    assert _at_cutoffs(client, route, scope, known="13:05").json()["projection_ready"] is True
    complete = project_topics(main.database(), S1, projection_id, model, Decimal(".001"), at("21:00", 20))
    assert complete["processed"] == 1 and complete["complete"] is True
    snapshot = _at_cutoffs(client, route, scope).json()
    assert snapshot["projection_ready"] is True and snapshot["projection_status"] == "ready"
    assert len(snapshot["topics"][0]["evidence"]) == 2
    _seed_message(scenario, 2, "13:15", "Alder Point relay was inspected again.", known="21:05")
    assert _at_cutoffs(client, route, scope).json()["projection_ready"] is True
    assert _at_cutoffs(client, route, scope, known="21:05").json()["projection_status"] == "partial"


def test_clarification_requires_eligible_support_at_both_cutoffs(client, scenario):
    opening = "Case A: Alder Point relay failed."
    fragment = "This one is damaged."
    support = "Dispatch confirms the damaged item is Alder Point's relay."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    _, fragment_id = _seed_message(scenario, 1, "13:04", fragment)
    _, support_id = _seed_message(scenario, 2, "13:10", support, incident=None)

    def respond(request):
        quote = request["record"]["text"]
        if quote == fragment:
            return [{"quote": fragment, "reason": "The object isn't identified"}]
        proposal = _relay_proposal(request)
        if quote == support:
            candidate, = request["unresolved"]
            proposal["clarifies"] = [{"id": candidate["id"], "quote": fragment}]
        return [proposal]

    project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("13:15", 20))
    scope, route = _incident_route(client, projection_id)
    before, = _at_cutoffs(client, route, scope, known="13:15").json()["topics"]
    items = {item["record_id"]: item for item in before["evidence"]}
    assert items[fragment_id]["clarified_by"] == items[support_id]["id"]
    fragment_route = f"{route}/{before['id']}/sources/{items[fragment_id]['id']}"
    support_route = f"{route}/{before['id']}/sources/{items[support_id]['id']}"

    _seed_message(scenario, 3, "13:05", "Case B: Alder Point pump failed.", incident="case-b", known="14:00")
    after, = _at_cutoffs(client, route, scope).json()["topics"]
    assert [item["quote"] for item in after["evidence"]] == [opening]
    for source_route in (fragment_route, support_route):
        assert _at_cutoffs(client, source_route, scope).status_code == 404
        assert _at_cutoffs(client, source_route, scope, known="13:15").status_code == 200
    audit_route = "/api/incident-topic-decisions"
    audit_before = _at_cutoffs(client, audit_route, scope, known="13:15").json()["decisions"]
    assert any(item["source"]["record_id"] == fragment_id and item["outcome"] == "clarified" for item in audit_before)
    audit_after = _at_cutoffs(client, audit_route, scope).json()["decisions"]
    revised = next(item for item in audit_after if item["source"]["record_id"] == fragment_id
                   and item.get("previous_topic_id"))
    assert revised["outcome"] == "unresolved" and revised["reason"] == "clarifying_passage_unavailable"
    assert revised["clarified_by"] is None and revised["previous_clarified_by"] == items[support_id]["id"]
    assert _at_cutoffs(client, route, scope, known="13:15").json()["topics"] == [before]
    assert _at_cutoffs(client, fragment_route, scope, valid="13:09", known="13:15").status_code == 404


def test_backfill_model_context_respects_both_replay_cutoffs(scenario):
    opening = "Case A: Alder Point relay failed."
    known_order = "Alder Point: order P-609 placed."
    later_order = "Alder Point: order P-610 placed."
    future_observation = "Alder Point: order P-611 placed."
    backfill = "Delivery confirmed."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a", known="14:00")
    _seed_message(scenario, 1, "13:01", known_order, known="14:05")
    _seed_message(scenario, 2, "13:02", later_order, known="17:00")
    _seed_message(scenario, 3, "13:20", future_observation, known="14:10")

    def respond(request):
        quote = request["record"]["text"]
        if quote == backfill:
            titles = {topic["title"] for incident in request["incidents"] for topic in incident["topics"]}
            assert known_order in titles
            assert later_order not in titles and future_observation not in titles
            assert "P-610" not in json.dumps(request) and "P-611" not in json.dumps(request)
            return [{"quote": backfill, "reason": "No order named"}]
        return [{**_relay_proposal(request, title=quote), "topic_id": None}]

    model = RecordedModel(respond)
    project_topics(main.database(), S1, projection_id, model, Decimal(1), at("17:00", 20))
    _seed_message(scenario, 4, "13:10", backfill, known="15:00")
    result = project_topics(main.database(), S1, projection_id, model, Decimal(1), at("15:00", 20))
    assert result["processed"] == 1 and model.calls[-1]["record"]["text"] == backfill


@pytest.mark.parametrize("mode", ["both_pending", "saved_followup", "legacy_recovery"])
def test_related_backfill_matches_one_pass_at_replay_cutoffs(client, scenario, mode, monkeypatch, capsys):
    import sys

    from backend import project_incident_topics
    from backend.app import incident_topic_projection

    opening = "Case A: Alder Point relay failed."
    placement = "Order P-612 placed."
    delivery = "Delivery confirmed."
    unrelated = "Order P-699 placed."

    def run(method):
        writing_legacy = False

        def seed(index, observed, known, body, **fields):
            return _seed_message(
                scenario, index, observed, body, known=known, model_version=f"{method}-import", **fields,
            )

        def respond(request):
            quote = request["record"]["text"]
            if quote == delivery:
                incident, = request["incidents"]
                order = next((topic for topic in incident["topics"] if topic["title"] == "P-612"), None)
                if writing_legacy or order is None:
                    return [{"quote": delivery, "reason": "No order in the candidate history"}]
                return [{**_relay_proposal(request, title="P-612"), "topic_id": order["id"]}]
            title = {opening: "Relay", placement: "P-612", unrelated: "P-699"}[quote]
            return [{**_relay_proposal(request, title=title), "topic_id": None}]

        projection_id, _ = seed(0, "13:00", "14:00", opening, incident="case-a")
        seed(3, "13:06", "17:00", unrelated)
        model = RecordedModel(respond)
        if method == "both_pending":
            project_topics(main.database(), S1, projection_id, model, Decimal(1), at("17:00", 20))
            assert [call["record"]["text"] for call in model.calls] == [opening, unrelated]
        if method == "saved_followup":
            seed(2, "13:10", "15:05", delivery)
            project_topics(main.database(), S1, projection_id, model, Decimal(1), at("17:00", 20))
            delivered = [call for call in model.calls if call["record"]["text"] == delivery]
            assert len(delivered) == 1 and "P-612" not in json.dumps(delivered[0])

        _, placement_id = seed(1, "13:02", "15:00", placement)
        if method != "saved_followup":
            _, delivery_id = seed(2, "13:10", "15:05", delivery)

        engine = main.database()
        if method == "legacy_recovery":
            # abc2d63 stored both backfilled calls after the 17:00 event,
            # and the saved delivery decision had no topic membership.
            writing_legacy = True
            with monkeypatch.context() as legacy:
                legacy.setattr(incident_topic_projection, "VERSION", "incident-topics-v1")
                project_topics(engine, S1, projection_id, model, Decimal(1), at("21:00", 20))
            writing_legacy = False
            with engine.begin() as conn:
                for offset, record_id in enumerate((placement_id, delivery_id), start=1):
                    conn.execute(text("""
                        UPDATE incident_topic_events SET known_at = :known
                        WHERE projection_id = :projection AND scenario_id = :scenario AND record_id = :record
                    """), {"known": at("17:00", 20).replace(microsecond=offset), "projection": projection_id,
                           "scenario": S1, "record": record_id})
            scope, route = _incident_route(client, projection_id)
            stale = _at_cutoffs(client, route, scope, known="15:05").raise_for_status().json()
            assert stale["projection_status"] == "needs_regeneration" and stale["projection_ready"] is False
            assert stale["topics"] == []
            with pytest.raises(ValueError, match="--regenerate"):
                project_topics(engine, S1, projection_id, model, Decimal(1), at("21:00", 20))
            with pytest.raises(ValueError, match="Recovery requires --known-at"):
                project_topics(engine, S1, projection_id, model, Decimal(1), at("15:05", 20), regenerate=True)
            limited = RecordedModel(respond, charge=Decimal(".001"))
            insufficient = project_topics(engine, S1, projection_id, limited, Decimal(".001"), at("21:00", 20),
                                          regenerate=True)
            assert insufficient["processed"] == 0 and insufficient["complete"] is False
            assert Decimal(insufficient["charged_usd"]) == Decimal(".001") and len(limited.calls) == 1
            with engine.connect() as conn:
                assert conn.execute(text("""
                    SELECT count(*) FROM incident_topic_events WHERE projection_id = :projection
                    AND version = :version
                """), {"projection": projection_id, "version": f"incident-topics-v1:{model.version}"}).scalar_one() == 4
            with monkeypatch.context() as cli:
                cli.setattr(sys, "argv", ["project_incident_topics", "--projection", projection_id, "--regenerate",
                                        "--known-at", at("21:00", 20).isoformat(), "--budget-usd", "1"])
                cli.setattr(project_incident_topics.OpenRouter, "from_env", lambda **_: model)
                cli.setattr(project_incident_topics, "TopicToolModel", lambda endpoint: endpoint)
                project_incident_topics.main()
            restored = json.loads(capsys.readouterr().out)
            assert restored["complete"] is True and restored["processed"] == 4
        else:
            result = project_topics(engine, S1, projection_id, model, Decimal(1), at("21:00", 20))
            assert result["complete"] is True
        saved = project_topics(engine, S1, projection_id, model, Decimal(1), at("21:00", 20))
        assert saved["processed"] == 0 and saved["complete"] is True
        prompt = next(call for call in reversed(model.calls) if call["record"]["text"] == delivery)
        scope, route = _incident_route(client, projection_id)
        snapshots = {}
        for valid, known in (("15:00", "14:59"), ("15:00", "15:00"), ("13:09", "15:05"),
                             ("15:00", "15:05"), ("15:00", "21:00")):
            data = _at_cutoffs(client, route, scope, valid=valid, known=known).raise_for_status().json()
            assert data["projection_ready"] is True
            snapshots[(valid, known)] = data["topics"]
        return prompt, snapshots, scope, route

    one_pass_prompt, one_pass, clean_scope, clean_route = run("one_pass")
    backfill_prompt, backfilled, _, _ = run(mode)
    for prompt in (one_pass_prompt, backfill_prompt):
        incident, = prompt["incidents"]
        order = next((topic for topic in incident["topics"] if topic["title"] == "P-612"), None)
        assert order is not None and order["summary"] == placement
        assert "source_history" in order["retrieved_by"]
        assert "P-699" not in json.dumps(prompt)
    assert backfill_prompt == one_pass_prompt
    assert backfilled == one_pass
    assert {topic["title"] for topic in backfilled[("15:00", "14:59")]} == {"Relay"}
    for cutoff, quotes in {
        ("15:00", "15:00"): [placement],
        ("13:09", "15:05"): [placement],
        ("15:00", "15:05"): [placement, delivery],
        ("15:00", "21:00"): [placement, delivery],
    }.items():
        order = next(topic for topic in backfilled[cutoff] if topic["title"] == "P-612")
        assert [item["quote"] for item in order["evidence"]] == quotes
        assert [item["association_known_at"] for item in order["evidence"]] == [
            at(instant, 20).isoformat().replace("+00:00", "Z") for instant in ("15:00", "15:05")[:len(quotes)]
        ]
    assert {topic["title"] for topic in backfilled[("15:00", "15:05")]} == {"P-612", "Relay"}
    assert {topic["title"] for topic in backfilled[("15:00", "21:00")]} == {"P-612", "P-699", "Relay"}
    assert _at_cutoffs(client, clean_route, clean_scope).json()["topics"] == one_pass[("15:00", "21:00")]


def test_disputed_linked_claim_keeps_unresolved_peer_out_of_evidence(client, scenario):
    opening = "Case A: Alder Point relay failed."
    linked = "Alder Point relay is out of service."
    peer = "Alder Point relay is in service."
    projection_id, _ = _seed_message(scenario, 0, "13:00", opening, incident="case-a")
    _, linked_id = _seed_message(scenario, 1, "13:01", linked)
    _, peer_id = _seed_message(scenario, 2, "13:02", peer)
    linked_claim = _seed_relay_claim(client, projection_id, linked_id, linked, "13:01", "out_of_service")
    peer_claim = _seed_relay_claim(client, projection_id, peer_id, peer, "13:02", "in_service", source_id="peer")

    def respond(request):
        if request["record"]["text"] == peer:
            return [{"quote": peer, "reason": "Incident membership unknown"}]
        return [_relay_proposal(request)]

    project_topics(main.database(), S1, projection_id, RecordedModel(respond), Decimal(1), at("21:00", 20))
    scope, route = _incident_route(client, projection_id)
    for clocks in ({"valid": "13:01"}, {"known": "13:01"}):
        before, = _at_cutoffs(client, route, scope, **clocks).json()["topics"]
        assert before["status"] == "unconfirmed" and before["conflicts"] == []
    after, = _at_cutoffs(client, route, scope).json()["topics"]
    assert after["status"] == after["summary"][0]["status"] == after["evidence"][-1]["status"] == "disputed"
    assert [item["quote"] for item in after["evidence"]] == [opening, linked]
    conflict, = after["conflicts"]
    assert conflict["status"] == "open" and conflict["claim_ids"] == [linked_claim]
    fact = _at_cutoffs(client, "/api/facts/station:test.operating_status", scope).raise_for_status().json()
    ledger_conflict, = fact["conflicts"]
    assert ledger_conflict["id"] == conflict["id"] and ledger_conflict["status"] == "open"
    assert {side["id"] for side in ledger_conflict["sides"]} == {linked_claim, peer_claim}
