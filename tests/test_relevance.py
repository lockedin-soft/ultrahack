import json
import sys
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from subprocess import check_output
from threading import Event
from uuid import uuid4

import httpx
import pytest
from google import genai
from google.genai.decisions import CreateDecisionRequest, CreateDecisionResponse

from backend import import_conversations
from backend.app import relevance, relevance_store
from backend.import_dataset import DATASET_ID, SCENARIOS, CorpusManifest
from backend.import_replay import RecordingModel, ReplayModel

S1, S2, _ = SCENARIOS
AUTH = {"Authorization": "Bearer relevance-test"}
TEAMS = ("ccp", "cci", "ccc", "regional_centre")
CASES = (
    ("Offshore wind loss is 1.9 GW, revised from 2.8 GW. No new public impact.",
     ("direct", "none", "none", "none"), False, "unknown", False, ("none", "none")),
    ("A broken line fitting needs replacement. The line is unavailable until 18:00, changing tonight's switching plan.",
     ("direct", "direct", "none", "none"), False, "unknown", False, ("none", "none")),
    ("Dutch spokesperson: please edit the wording of the press draft.",
     ("none", "none", "direct", "none"), False, "unknown", False, ("none", "none")),
    ("Outages span three regions. The count of 650,000 affected customers is provisional.",
     ("direct", "context", "direct", "direct"), True, "unknown", False, ("none", "none")),
    ("Correction: 525,000 customers affected by the reported three-region outage.",
     ("context", "none", "direct", "direct"), True, "unknown", False, ("none", "none")),
    ("Please send the meeting link.",
     ("none", "none", "none", "none"), False, "unknown", False, ("none", "none")),
    ("CC Noord must switch the feed at North Test Station.",
     ("direct", "none", "none", "direct"), False, "noord", False, ("direct", "none")),
    ("Fluvius was told about the switching plan for North Test Station.",
     ("none", "none", "none", "context"), False, "noord", False, ("context", "none")),
    ("The line at South Test Station in Sud is restored.",
     ("direct", "context", "none", "direct"), False, "sud", False, ("none", "direct")),
    ("Coordinate switching and crews at North Test Station and South Test Station.",
     ("direct", "context", "none", "direct"), False, "both", False, ("direct", "direct")),
    ("Unconfirmed: a fallen conductor is across a public road in Noord. Keep people away.",
     ("context", "direct", "direct", "context"), True, "noord", True, ("direct", "direct")),
    ("Maintenance logging requires a follow-up. The location is missing.",
     ("none", "context", "none", "context"), False, "unknown", False, ("none", "none")),
    ("A major outage confined to Noord affects a large population. No immediate safety hazard is reported.",
     ("direct", "context", "direct", "context"), True, "noord", False, ("context", "none")),
    ("Reported fallen conductor: field crews must stand clear. Location is still unknown.",
     ("none", "direct", "context", "none"), False, "unknown", True, ("direct", "direct")),
)


class StubDecisions:
    def __init__(self):
        self.calls = []
        self.failure = None
        self.input_tokens = 1_000
        self.cases = CASES

    def create(self, **request):
        self.calls.append(request)
        validated = CreateDecisionRequest.model_validate({k: request[k] for k in ("input", "model", "questions")})
        assert set(validated.questions) == {*TEAMS, "affected_scope", "shared_high_impact", "cross_region_safety"}
        assert request["api_version"] == "v1beta"
        item = json.loads(request["input"])["item"]
        body = item["body"]
        levels, shared, scope, safety, _ = next(case[1:] for case in self.cases if case[0] == body)
        choices = dict(zip(TEAMS, levels, strict=True))
        choices.update(affected_scope=scope, shared_high_impact="yes" if shared else "no",
                       cross_region_safety="yes" if safety else "no")
        answers = {}
        for question, value in choices.items():
            selected = value if value in ("none", "unknown", "no") else f"{value}_e1"
            probabilities = {key: float(key == selected) for key in request["questions"][question]["criteria"]}
            answers[question] = {"type": "choice", "choice": selected, "confidence": 1.0,
                                 "probabilities": probabilities}
        if self.failure:
            self.failure(body, answers)
        usage = {"total_input_tokens": self.input_tokens} if self.input_tokens is not None else None
        return CreateDecisionResponse.model_validate({"answers": answers, "usage": usage})


class EmptyExtractor:
    version = "relevance-replay"

    def estimate(self, messages):
        return Decimal(0)

    def complete(self, messages):
        return "[]", Decimal(0)


@pytest.fixture
def relevance_env(client, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "relevance-test")
    profile = (Path(__file__).resolve().parents[1] / "data/ontology/grid-v1.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:north", "type": "station", "aliases": ["North Test Station"], "region": "Flanders"},
        {"id": "station:south", "type": "station", "aliases": ["South Test Station"], "region": "Wallonia"},
        {"id": "contact:dispatcher", "type": "contact", "aliases": ["Synthetic Noord dispatcher"],
         "rosters": {S1: {"role": "CC Noord dispatcher"}}},
    ]}).raise_for_status()
    monkeypatch.setenv("ULTRAHACK_DECISIONS_API_KEY", "stub")
    stub = StubDecisions()

    class Client:
        def __init__(self, *, api_key, **_):
            assert api_key == "stub"
            self.decisions = stub

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

    monkeypatch.setattr(genai, "Client", Client)
    return stub


def api(client, method, path, **kwargs):
    return client.request(method, path, headers=AUTH, **kwargs).raise_for_status().json()


def route(identifier):
    return f"/api/source-evidence/{identifier}/relevance"


def test_relevance_replay_survives_restart_and_retries_invalid_results(client, relevance_env, tmp_path):
    stub = relevance_env

    def corrupt_one(body, answers):
        if body == CASES[1][0]:
            answers.pop("ccc")

    stub.failure = corrupt_one
    digests = {}
    for scenario, indexes in ((S1, range(len(CASES))), (S2, (3, 4))):
        folder = tmp_path / SCENARIOS[scenario] / "teams"
        folder.mkdir(parents=True)
        for index in indexes:
            if scenario == S1 and index in (3, 4):
                continue
            body = CASES[index][0]
            message = {"id": str(index), "body": {"content": body},
                       "from": {"user": {"displayName": "Synthetic Noord dispatcher"}}}
            if index != 11:
                message["createdDateTime"] = f"2027-01-19T13:{index:02}:00Z"
            path = folder / f"{index:02}.json"
            content = json.dumps({"messages": [message]}).encode()
            path.write_bytes(content)
            digests[path.relative_to(tmp_path).as_posix()] = sha256(content).hexdigest()

    manifest = CorpusManifest("synthetic-relevance", "synthetic-relevance", digests)
    capture = tmp_path / "saved-attempts.jsonl"

    def run(model):
        return import_conversations.run_import(
            lambda method, path, **kwargs: api(client, method, path, **kwargs),
            model, tmp_path, DATASET_ID, [S1, S2], "grid-v1", manifest=manifest,
        )

    with capture.open("w") as stream:
        receipt = run(RecordingModel(EmptyExtractor(), stream))
    assert receipt["status"] == "complete"
    assert receipt["record_counts"] == {"zero_claims": len(CASES)}
    ids = {int(Path(file["path"]).stem): file["records"][0]["record_id"]
           for file in receipt["files"] if file["records"]}
    assert len(stub.calls) == len(ids) == len(CASES)
    assert ids[3] != ids[4]
    # Read with the same API in a new interpreter, which has no importer or stub state.
    results = json.loads(check_output([sys.executable, "-c", """
import json, sys
from fastapi.testclient import TestClient
from backend.app.main import app
with TestClient(app) as client:
    print(json.dumps({key: client.get(path, headers={'Authorization': 'Bearer relevance-test'})
                      .raise_for_status().json() for key, path in json.loads(sys.argv[1]).items()}))
""", json.dumps({index: route(identifier) for index, identifier in ids.items()})]))
    for index, (body, levels, shared, scope, safety, regional) in enumerate(CASES):
        result = results[str(index)]
        assert result["item"]["id"] == ids[index] and result["item"]["body"] == body
        assert result["item"]["channel"] == "teams"
        assert (result["item"]["source_time"] is None) is (index == 11)
        [assessment] = result["assessments"]
        assert assessment["input_revision"] and assessment["policy_version"] and assessment["evaluated_at"]
        if index == 1:
            assert assessment["status"] == "failed" and assessment["result"] is None
            assert assessment["error"] == "invalid_decisions_response"
            continue
        assert assessment["status"] == "completed"
        stored = assessment["result"]
        assert tuple(stored["teams"][team]["level"] for team in TEAMS) == levels
        for team, level in zip(TEAMS, levels, strict=True):
            if level != "none":
                assert stored["teams"][team]["reason"]
                citation = stored["teams"][team]["evidence"][0]
                assert body[citation["start"]:citation["end"]] == citation["quote"]
        assert stored["shared_high_impact"] is shared
        assert stored["affected_scope"] == scope
        assert stored["cross_region_safety"] is safety
        assert bool(stored["shared_high_impact_support"]) is shared
        assert bool(stored["cross_region_safety_support"]) is safety
        assert bool(stored["affected_scope_support"]) is (scope != "unknown")
        assert tuple(stored["effective_regional"][region] for region in ("noord", "sud")) == regional
        assert tuple(stored["effective_central"][team] for team in TEAMS[:3]) == (
            ("direct",) * 3 if shared else levels[:3])

    offline = run(ReplayModel(capture))
    assert offline["status"] == "complete"
    assert len(stub.calls) == len(CASES)
    assert api(client, "GET", route(ids[1])) == results["1"]

    assert "650,000 affected customers is provisional" in results["3"]["item"]["body"]
    assert "Unconfirmed" in results["10"]["item"]["body"]
    assert "525,000 customers" in results["4"]["item"]["body"]
    south_request = next(json.loads(call["input"]) for call in stub.calls if CASES[8][0] in call["input"])
    assert south_request["context"]["source_role"] == "CC Noord dispatcher"
    assert south_request["context"]["scope_references"]["south test station"]["station:south"] == ["sud"]

    item_route = route(ids[1])
    revision = results["1"]["assessments"][0]["input_revision"]
    stub.failure = None
    initial = api(client, "POST", item_route, params={"input_revision": revision})
    assert initial["status"] == "completed"
    assert initial["result"]["teams"]["cci"]["level"] == "direct"
    stub.failure = corrupt_one
    assert Decimal(initial.pop("charged_usd")) == Decimal("0.0001")
    assert api(client, "POST", item_route, params={"input_revision": revision}) == {**initial, "charged_usd": "0"}
    assert api(client, "GET", item_route)["assessments"] == [initial]
    assert len(stub.calls) == len(CASES) + 1


def test_pending_concurrent_retry_and_new_policy(client, relevance_env, monkeypatch):
    upload = {"run_id": str(uuid4()), "dataset_id": DATASET_ID, "scenario_ids": [S1],
              "config_version": "grid-v1", "model_version": "replay", "scenario_id": S1,
              "path": f"{SCENARIOS[S1]}/teams/pending.json", "channel": "teams", "sha256": "a" * 64,
              "error": None, "records": [{"locator": "/messages/0", "conversation": "Operations",
                 "body": CASES[10][0], "source_time": None, "source_time_text": None,
                 "metadata": {"confirmation_status": "unconfirmed"}}]}
    registration = api(client, "POST", "/api/source-evidence", json=upload)
    [identifier] = registration["record_ids"]
    path = route(identifier)
    assert client.get(path).status_code == 401
    assert client.get(route("a" * 64), headers=AUTH).status_code == 404
    item = api(client, "GET", path)
    assert item["item"]["metadata"]["confirmation_status"] == "unconfirmed"
    [pending] = item["assessments"]
    assert pending["status"] == "pending" and pending["result"] is None
    params = {"input_revision": pending["input_revision"]}
    status_path = f"{path}/{pending['input_revision']}"
    assert client.get(status_path).status_code == 401
    assert client.get(f"{path}/{'a' * 64}", headers=AUTH).status_code == 404
    assert api(client, "GET", status_path) == {key: pending[key] for key in
                                              ("input_revision", "policy_version", "status", "error")}
    assert registration["relevance"][identifier] == pending["input_revision"]
    monkeypatch.delenv("ULTRAHACK_DECISIONS_API_KEY")
    assert api(client, "POST", path, params=params) == {**pending, "charged_usd": "0"}
    assert relevance_env.calls == []
    monkeypatch.setenv("ULTRAHACK_DECISIONS_API_KEY", "stub")

    entered, finish = Event(), Event()

    def hold_response(_, answers):
        entered.set()
        assert finish.wait(5)

    relevance_env.failure = hold_response
    with ThreadPoolExecutor() as executor:
        first = executor.submit(api, client, "POST", path, params=params)
        try:
            assert entered.wait(5)
            assert api(client, "POST", path, params=params) == {**pending, "charged_usd": "0"}
        finally:
            finish.set()
        completed = first.result(timeout=5)
    assert completed["status"] == "completed"
    assert Decimal(completed.pop("charged_usd")) == Decimal("0.0001")
    assert len(relevance_env.calls) == 1
    relevance_env.failure = None
    monkeypatch.setattr(relevance_store, "POLICY_VERSION", "next-policy")
    assert api(client, "POST", "/api/source-evidence", json=upload)["record_ids"] == [identifier]
    successor = api(client, "POST", path, params=params)
    assert successor["status"] == "completed" and successor["policy_version"] == "next-policy"
    successor.pop("charged_usd")
    assert api(client, "GET", path)["assessments"] == [successor, completed]

    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:road", "type": "station", "aliases": ["public road"], "region": "Flanders"},
    ]}).raise_for_status()
    registration = api(client, "POST", "/api/source-evidence", json=upload)
    new_revision = registration["relevance"][identifier]
    assert new_revision != successor["input_revision"]
    revised = api(client, "POST", path, params={"input_revision": new_revision})
    assert revised["status"] == "completed" and revised["policy_version"] == successor["policy_version"]
    revised.pop("charged_usd")
    assert api(client, "GET", path)["assessments"] == [revised, successor, completed]


@pytest.mark.parametrize("status_code", [200, 500])
def test_decisions_sdk_sends_single_v1beta_request(monkeypatch, status_code):
    native_client = genai.Client
    calls = []

    def provider(request):
        calls.append(request)
        payload = json.loads(request.content)
        assert payload["model"] == relevance.MODEL
        assert set(payload["questions"]) == {*TEAMS, "affected_scope", "shared_high_impact", "cross_region_safety"}
        assert json.loads(payload["input"])["item"]["body"] == CASES[5][0]
        if status_code == 500:
            return httpx.Response(500, json={"error": {"code": 500, "status": "INTERNAL"}})
        selected = dict.fromkeys(TEAMS, "none") | {"affected_scope": "unknown", "shared_high_impact": "no",
                                                   "cross_region_safety": "no"}
        answers = {name: {"type": "choice", "choice": selected[name], "confidence": 1,
                          "probabilities": {option: int(option == selected[name]) for option in question["criteria"]}}
                   for name, question in payload["questions"].items()}
        return httpx.Response(200, json={"answers": answers, "usage": {"total_input_tokens": 2_500}})

    def client(**kwargs):
        kwargs["http_options"]["base_url"] = "https://provider.invalid"
        kwargs["http_options"]["httpx_client"] = httpx.Client(transport=httpx.MockTransport(provider))
        return native_client(**kwargs)

    monkeypatch.setattr(genai, "Client", client)
    result, error, charge = relevance.evaluate({"body": CASES[5][0], "locator": "/messages/0", "metadata": {}},
                                       {}, relevance.POLICY_VERSION, "stub")
    if status_code == 200:
        assert error is None and charge == Decimal("0.00025")
        assert {team: data["level"] for team, data in result["teams"].items()} == dict.fromkeys(TEAMS, "none")
    else:
        assert result is None and error == "decisions_unavailable" and charge is None
    [request] = calls
    assert request.method == "POST" and request.url.path == "/v1beta/decisions"


def register_item(client, metadata, *, body=CASES[5][0]):
    upload = {"run_id": str(uuid4()), "dataset_id": DATASET_ID, "scenario_ids": [S1],
              "config_version": "grid-v1", "model_version": "relevance-replay", "scenario_id": S1,
              "path": f"{SCENARIOS[S1]}/teams/inspection.json", "channel": "teams", "sha256": "b" * 64,
              "error": None, "records": [{"locator": "/messages/0", "conversation": "Operations",
                 "body": body, "source_time": None, "source_time_text": None, "metadata": metadata}]}
    return api(client, "POST", "/api/source-evidence", json=upload)


def select(answer, choice):
    answer.update(choice=choice, probabilities=dict.fromkeys(answer["probabilities"], 0.0) | {choice: 1.0})


@pytest.mark.parametrize(("metadata", "field", "unsupported"), [
    ({}, "affected_scope", "both_confirmation_status"),
    ({}, "cross_region_safety", "yes_confirmation_status"),
    ({"affected_scope": "noord"}, "affected_scope", "both_affected_scope"),
    ({"affected_scope": "noord"}, "cross_region_safety", "yes_affected_scope"),
    ({"asset": "station:north"}, "cross_region_safety", "yes_asset"),
    ({"location": "Noord"}, "cross_region_safety", "yes_location"),
    ({"assigned_centre": "CC Noord"}, "cross_region_safety", "yes_assigned_centre"),
    ({"impact": 2500}, "cross_region_safety", "yes_impact"),
    ({"impact": "2500"}, "cross_region_safety", "yes_impact"),
    ({"asset": "station:north"}, "affected_scope", "sud_asset"),
    ({"location": "North Test Station"}, "affected_scope", "both_location"),
    ({"location": "Unlisted location"}, "affected_scope", "noord_location"),
    ({"assigned_centre": "CC-Sud"}, "affected_scope", "noord_assigned_centre"),
    ({"affected_scope": "noord"}, "shared_high_impact", "yes_affected_scope"),
    ({"impact": "2500"}, "shared_high_impact", "yes_impact"),
    ({"impact": "Noord"}, "shared_high_impact", "yes_impact"),
    ({"asset": "station:north"}, "ccp", "direct_asset"),
    ({"location": "Noord"}, "cci", "context_location"),
    ({"assigned_centre": "CC Noord"}, "ccc", "direct_assigned_centre"),
    ({"affected_scope": "noord"}, "regional_centre", "context_affected_scope"),
])
def test_ingestion_rejects_unsupported_choices_and_allows_retry(
    client, relevance_env, metadata, field, unsupported,
):
    metadata = {**metadata, "confirmation_status": "unconfirmed"}
    uploaded = register_item(client, metadata)
    [identifier] = uploaded["record_ids"]
    path = route(identifier)
    params = {"input_revision": uploaded["relevance"][identifier]}

    relevance_env.failure = lambda _, answers: select(answers[field], unsupported)
    failed = api(client, "POST", path, params=params)
    assert failed["status"] == "failed"
    assert failed["error"] == "invalid_decisions_response"
    assert failed["result"] is None
    [request] = relevance_env.calls
    assert json.loads(request["input"])["item"]["metadata"] == metadata
    assert unsupported not in request["questions"][field]["criteria"]
    stored = api(client, "GET", path)
    assert stored["item"]["metadata"] == metadata
    [assessment] = stored["assessments"]
    assert assessment["status"] == "failed" and assessment["result"] is None

    relevance_env.failure = None
    completed = api(client, "POST", path, params=params)
    assert completed["status"] == "completed"
    assert completed["input_revision"] == failed["input_revision"]
    assert completed["policy_version"] == failed["policy_version"]
    assert completed["result"]["affected_scope"] == "unknown"
    assert completed["result"]["cross_region_safety"] is False
    assert completed["result"]["shared_high_impact"] is False
    assert set(completed["result"]["effective_central"].values()) == {"none"}
    assert completed["result"]["effective_regional"] == {"noord": "none", "sud": "none"}
    assert len(api(client, "GET", path)["assessments"]) == 1
    assert len(relevance_env.calls) == 2


@pytest.mark.parametrize(("index", "scope", "hazard_evidence"), [
    (10, "noord", "e1"),
    (10, "noord", "impact"),
    (13, "unknown", "e1"),
])
def test_ingestion_retains_unconfirmed_safety_alert_with_source_evidence(
    client, relevance_env, index, scope, hazard_evidence,
):
    metadata = {"confirmation_status": "unconfirmed"}
    if scope == "noord":
        metadata["affected_scope"] = scope
    if hazard_evidence == "impact":
        metadata["impact"] = "Reported fallen conductor across a public road. Keep people away."
    original_body, *expected = CASES[index]
    body = original_body.replace(" in Noord", "") if scope == "noord" else original_body
    if body != original_body:
        relevance_env.cases += ((body, *expected),)
    uploaded = register_item(client, metadata, body=body)
    [identifier] = uploaded["record_ids"]
    path = route(identifier)

    def choose_evidence(_, answers):
        if scope == "noord":
            select(answers["affected_scope"], "noord_affected_scope")
        select(answers["cross_region_safety"], f"yes_{hazard_evidence}")

    relevance_env.failure = choose_evidence
    completed = api(client, "POST", path, params={"input_revision": uploaded["relevance"][identifier]})
    assert completed["status"] == "completed"

    [request] = relevance_env.calls
    payload = json.loads(request["input"])
    assert payload["item"]["metadata"] == metadata
    assert "confirmation_status" not in payload["evidence"]
    stored = api(client, "GET", path)
    assert stored["item"]["metadata"] == metadata
    assert stored["item"]["body"] == body
    [assessment] = stored["assessments"]
    assert assessment["status"] == "completed"
    result = assessment["result"]
    assert result["affected_scope"] == scope
    assert result["cross_region_safety"] is True
    assert result["effective_regional"] == {"noord": "direct", "sud": "direct"}
    assert result["cross_region_safety_support"]["evidence"] == [payload["evidence"][hazard_evidence]]
    if scope == "noord":
        choices = request["questions"]["affected_scope"]["criteria"]
        assert [choice for choice in choices if choice.endswith("_affected_scope")] == ["noord_affected_scope"]
        assert result["affected_scope_support"]["evidence"] == [{"metadata_field": "affected_scope", "value": "noord"}]
    else:
        assert result["affected_scope_support"] is None


def test_ingestion_with_only_scope_metadata_has_no_positive_safety_choice(client, relevance_env):
    metadata = {"affected_scope": "noord"}
    relevance_env.cases += (("", ("none",) * 4, False, "unknown", False, ("none", "none")),)
    uploaded = register_item(client, metadata, body="")
    [identifier] = uploaded["record_ids"]

    def choose_evidence(_, answers):
        select(answers["affected_scope"], "noord_affected_scope")
        select(answers["cross_region_safety"], "no-insufficient")

    relevance_env.failure = choose_evidence
    completed = api(client, "POST", route(identifier), params={"input_revision": uploaded["relevance"][identifier]})
    assert completed["status"] == "completed"
    result = completed["result"]
    assert result["affected_scope"] == "noord"
    assert result["cross_region_safety"] is False
    assert result["cross_region_safety_support"] is None
    [request] = relevance_env.calls
    assert set(request["questions"]["cross_region_safety"]["criteria"]) == {"no", "no-insufficient"}


@pytest.mark.parametrize(("field", "label", "reference"), [
    ("asset", "station:inspection", "station:inspection"),
    ("location", "Synthetic South Town", "municipality:station:inspection"),
])
def test_metadata_only_scope_is_snapshotted_for_decisions(client, relevance_env, field, label, reference):
    metadata = {field: label}
    uploaded = register_item(client, metadata)
    [identifier] = uploaded["record_ids"]
    original = uploaded["relevance"][identifier]
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:inspection", "type": "station", "region": "Wallonia", "municipality": "Synthetic South Town"},
    ]}).raise_for_status()
    uploaded = register_item(client, metadata)
    assert uploaded["record_ids"] == [identifier]
    revision = uploaded["relevance"][identifier]
    assert revision != original

    def choose_metadata(_, answers):
        scope = answers["affected_scope"]
        scope["choice"] = f"sud_{field}"
        scope["probabilities"] = {key: float(key == scope["choice"]) for key in scope["probabilities"]}

    relevance_env.failure = choose_metadata
    assessment = api(client, "POST", route(identifier), params={"input_revision": revision})
    assert assessment["result"]["affected_scope"] == "sud"
    assert assessment["result"]["affected_scope_support"]["evidence"] == [
        {"metadata_field": field, "value": label},
    ]
    expected = {label.casefold(): {reference: ["sud"]}}
    assert json.loads(relevance_env.calls[0]["input"])["context"]["scope_references"] == expected
    latest, prior = api(client, "GET", route(identifier))["assessments"]
    assert latest["context"]["scope_references"] == expected
    assert prior["context"]["scope_references"] == {}


@pytest.mark.parametrize("body", ["North Test Station", "2500"])
def test_ingestion_bare_reference_or_number_cannot_support_relevance_or_overrides(client, relevance_env, body):
    relevance_env.cases += ((body, ("none",) * 4, False, "unknown", False, ("none", "none")),)
    upload = register_item(client, {}, body=body)
    [identifier] = upload["record_ids"]
    completed = api(client, "POST", route(identifier), params={"input_revision": upload["relevance"][identifier]})
    assert completed["status"] == "completed"
    [request] = relevance_env.calls
    for team in TEAMS:
        assert set(request["questions"][team]["criteria"]) == {"none", "none-insufficient"}
    for question in ("shared_high_impact", "cross_region_safety"):
        assert set(request["questions"][question]["criteria"]) == {"no", "no-insufficient"}


def test_ingestion_limits_evidence_by_question_and_keeps_mapped_asset_and_outage(client, relevance_env):
    metadata = {
        "asset": "station:north",
        "affected_scope": "noord",
        "location": "Wallonia",
        "assigned_centre": "CC-Sud",
        "impact": CASES[3][0],
        "confirmation_status": "unconfirmed",
    }
    upload = register_item(client, metadata, body=CASES[3][0])
    [identifier] = upload["record_ids"]
    path = route(identifier)
    relevance_env.failure = lambda _, answers: select(answers["affected_scope"], "noord_asset")
    completed = api(client, "POST", path, params={"input_revision": upload["relevance"][identifier]})
    assert completed["status"] == "completed"

    [request] = relevance_env.calls
    criteria = {name: set(question["criteria"]) for name, question in request["questions"].items()}
    team_choices = {"none", "context_e1", "context_impact", "direct_e1", "direct_impact"}
    for team in TEAMS:
        assert criteria[team] == team_choices
    assert criteria["shared_high_impact"] == criteria["cross_region_safety"] == {"no", "yes_e1", "yes_impact"}
    assert criteria["affected_scope"] == {
        "unknown", "noord_e1", "sud_e1", "both_e1", "noord_impact", "sud_impact", "both_impact",
        "noord_asset", "noord_affected_scope", "sud_location", "sud_assigned_centre",
    }
    stored = api(client, "GET", path)
    assert stored["item"]["metadata"] == metadata
    [assessment] = stored["assessments"]
    result = assessment["result"]
    assert result["affected_scope"] == "noord"
    assert result["affected_scope_support"]["evidence"] == [{"metadata_field": "asset", "value": "station:north"}]
    assert result["shared_high_impact"] is True
    assert result["shared_high_impact_support"]["evidence"][0]["quote"] == CASES[3][0]
    assert set(result["effective_central"].values()) == {"direct"}
    assert result["effective_regional"] == {"noord": "direct", "sud": "none"}


@pytest.mark.parametrize(("assets", "scope"), [
    (["station:north", "station:south"], "both"),
    (["station:north", "station:unlisted"], None),
    ("shared station alias", None),
])
def test_ingestion_distinguishes_multiple_affected_assets_from_ambiguous_references(
    client, relevance_env, assets, scope,
):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:extra-north", "type": "station", "aliases": ["shared station alias"], "region": "Flanders"},
        {"id": "station:extra-south", "type": "station", "aliases": ["shared station alias"], "region": "Wallonia"},
    ]}).raise_for_status()
    upload = register_item(client, {"asset": assets}, body=CASES[9][0])
    [identifier] = upload["record_ids"]
    if scope:
        relevance_env.failure = lambda _, answers: select(answers["affected_scope"], f"{scope}_asset")
    completed = api(client, "POST", route(identifier), params={"input_revision": upload["relevance"][identifier]})
    assert completed["status"] == "completed"
    [request] = relevance_env.calls
    choices = request["questions"]["affected_scope"]["criteria"]
    assert {choice for choice in choices if choice.endswith("_asset")} == ({f"{scope}_asset"} if scope else set())
    result = completed["result"]
    assert result["affected_scope"] == "both"
    expected = {"metadata_field": "asset", "value": assets} if scope else json.loads(request["input"])["evidence"]["e1"]
    assert result["affected_scope_support"]["evidence"] == [expected]


def add_regional_references(client):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:town-north", "type": "station", "municipality": "Test Town", "region": "Flanders"},
        {"id": "station:town-south", "type": "station", "municipality": "Test Town", "region": "Wallonia"},
        {"id": "station:boundary-north", "type": "station", "municipality": "Boundary Town", "region": "Flanders"},
        {"id": "station:boundary-unmapped", "type": "station", "municipality": "Boundary Town", "region": "Outside"},
        {"id": "station:region-alias", "type": "station", "aliases": ["Flanders"], "region": "Wallonia"},
        {"id": "circuit:partial", "type": "circuit", "aliases": ["Unresolved Circuit"],
         "from_station_id": "station:north", "to_station_id": "station:unlisted"},
        {"id": "circuit:unmapped", "type": "circuit",
         "from_station_id": "station:north", "to_station_id": "station:boundary-unmapped"},
        {"id": "contact:non-station", "type": "contact", "region": "Flanders"},
        {"id": "circuit:wrong-endpoint-type", "type": "circuit",
         "from_station_id": "station:north", "to_station_id": "contact:non-station"},
        {"id": "circuit:cross-region", "type": "circuit",
         "from_station_id": "station:north", "to_station_id": "station:south"},
        {"id": "circuit:noord", "type": "circuit",
         "from_station_id": "station:north", "to_station_id": "station:town-north"},
    ]}).raise_for_status()


@pytest.mark.parametrize(("metadata", "field", "unsupported", "alias", "alternatives"), [
    ({"impact": "North Test Station"}, "cross_region_safety", "yes_impact", "north test station", [["noord"]]),
    ({"location": "Test Town"}, "affected_scope", "both_location", "test town", [["noord"], ["sud"]]),
    ({"asset": "circuit:partial"}, "affected_scope", "noord_asset", "circuit:partial", [[]]),
    ({"asset": "circuit:unmapped"}, "affected_scope", "noord_asset", "circuit:unmapped", [[]]),
    ({"impact": "Unresolved Circuit."}, "shared_high_impact", "yes_impact", "unresolved circuit", [[]]),
    ({"location": "Boundary Town"}, "affected_scope", "noord_location", "boundary town", [[], ["noord"]]),
    ({"location": "Flanders"}, "affected_scope", "noord_location", "flanders", [["sud"]]),
    ({"asset": "circuit:wrong-endpoint-type"}, "affected_scope", "noord_asset", "circuit:wrong-endpoint-type", [[]]),
])
def test_ingestion_rejects_ambiguous_and_partial_reference_choices(
    client, relevance_env, metadata, field, unsupported, alias, alternatives,
):
    add_regional_references(client)
    upload = register_item(client, metadata)
    [identifier] = upload["record_ids"]
    path = route(identifier)
    params = {"input_revision": upload["relevance"][identifier]}

    relevance_env.failure = lambda _, answers: select(answers[field], unsupported)
    failed = api(client, "POST", path, params=params)
    assert failed["status"] == "failed"
    assert failed["error"] == "invalid_decisions_response"
    assert failed["result"] is None
    [request] = relevance_env.calls
    assert unsupported not in request["questions"][field]["criteria"]
    expected = json.loads(request["input"])["context"]["scope_references"][alias]
    assert sorted(expected.values()) == alternatives

    relevance_env.failure = None
    completed = api(client, "POST", path, params=params)
    assert completed["status"] == "completed"
    assert completed["input_revision"] == failed["input_revision"]
    assert completed["policy_version"] == failed["policy_version"]
    assert completed["result"]["affected_scope"] == "unknown"
    assert completed["result"]["shared_high_impact"] is False
    assert completed["result"]["cross_region_safety"] is False
    stored = api(client, "GET", path)
    assert stored["item"]["metadata"] == metadata
    [assessment] = stored["assessments"]
    assert assessment["context"]["scope_references"][alias] == expected
    assert len(relevance_env.calls) == 2


@pytest.mark.parametrize(("asset", "scope", "regions"), [
    ("circuit:cross-region", "both", ["noord", "sud"]),
    ("circuit:noord", "noord", ["noord"]),
    ("circuit:partial", "unknown", []),
])
def test_ingestion_uses_descriptive_impact_and_complete_circuit_mappings(client, relevance_env, asset, scope, regions):
    add_regional_references(client)
    location = "North Test Station" if regions else "Unresolved Circuit"
    impact = f"Unconfirmed: a fallen conductor near {location} blocks a public road."
    metadata = {"asset": asset, "impact": impact, "confirmation_status": "unconfirmed"}
    upload = register_item(client, metadata)
    [identifier] = upload["record_ids"]

    def choose_evidence(_, answers):
        if regions:
            select(answers["affected_scope"], f"{scope}_asset")
        select(answers["cross_region_safety"], "yes_impact")

    relevance_env.failure = choose_evidence
    completed = api(client, "POST", route(identifier), params={"input_revision": upload["relevance"][identifier]})
    assert completed["status"] == "completed"
    [request] = relevance_env.calls
    references = json.loads(request["input"])["context"]["scope_references"]
    assert references[asset][asset] == regions
    assert location.casefold() in references
    result = completed["result"]
    assert result["affected_scope"] == scope
    if regions:
        assert result["affected_scope_support"]["evidence"] == [{"metadata_field": "asset", "value": asset}]
    else:
        assert result["affected_scope_support"] is None
    assert result["cross_region_safety"] is True
    assert result["effective_regional"] == {"noord": "direct", "sud": "direct"}
    assert result["cross_region_safety_support"]["evidence"] == [{"metadata_field": "impact", "value": impact}]


def test_malformed_reference_geography_does_not_block_registration(client, relevance_env):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:bad-town", "type": "station", "region": "Flanders", "municipality": ["Town A", "Town B"]},
        {"id": "station:bad-region", "type": "station", "region": ["Wallonia"], "municipality": "A town"},
        {"id": "circuit:bad-endpoint", "type": "circuit", "from_station_id": ["station:north"]},
    ]}).raise_for_status()
    [identifier] = register_item(client, {"asset": ["station:bad-region", "circuit:bad-endpoint"]})["record_ids"]
    [assessment] = api(client, "GET", route(identifier))["assessments"]
    assert assessment["status"] == "pending"
    assert assessment["context"]["scope_references"] == {
        "station:bad-region": {"station:bad-region": []},
        "circuit:bad-endpoint": {"circuit:bad-endpoint": []},
    }


def test_inconsistent_confidence_fails_and_can_be_retried(client, relevance_env):
    uploaded = register_item(client, {})
    [identifier] = uploaded["record_ids"]
    path = route(identifier)
    params = {"input_revision": uploaded["relevance"][identifier]}

    def disagree(_, answers):
        answers["ccp"]["confidence"] = 0.0

    relevance_env.failure = disagree
    failed = api(client, "POST", path, params=params)
    assert failed["status"] == "failed"
    assert failed["error"] == "invalid_decisions_response"
    assert failed["result"] is None
    [stored] = api(client, "GET", path)["assessments"]
    assert stored["status"] == "failed"
    relevance_env.failure = None
    completed = api(client, "POST", path, params=params)
    assert completed["status"] == "completed"
    assert len(api(client, "GET", path)["assessments"]) == 1
    assert len(relevance_env.calls) == 2


@pytest.mark.parametrize(("budget", "tokens", "extractions", "decisions", "spent", "unconfirmed", "stop"), [
    ("0.05", 200000, 0, 0, "0", "0", "budget_stop"),
    ("0.18", 200000, 2, 0, "0.16", "0", "budget_stop"),
    ("0.19", 200000, 2, 1, "0.18", "0", "budget_stop"),
    ("0.19", None, 2, 1, "0.16", "0.0262144", "budget_stop"),
    ("0.30", 400000, 2, 1, "0.20", "0", "charge_outside_bound"),
    ("0.30", 200000, 2, 2, "0.20", "0", None),
])
def test_extraction_and_decisions_share_run_budget(
    client, relevance_env, tmp_path, budget, tokens, extractions, decisions, spent, unconfirmed, stop,
):
    events = []
    relevance_env.input_tokens = tokens
    relevance_env.failure = lambda *_: events.append("decision")

    class ChargedExtractor(EmptyExtractor):
        def estimate(self, messages):
            return Decimal("0.10")

        def complete(self, messages):
            events.append("extraction")
            return "[]", Decimal("0.08")

    path = tmp_path / SCENARIOS[S1] / "teams" / "budget.json"
    path.parent.mkdir(parents=True)
    data = json.dumps({"messages": [
        {"id": str(index), "body": {"content": body}} for index, (body, *_) in enumerate(CASES[:2])
    ]}).encode()
    path.write_bytes(data)
    manifest = CorpusManifest("budget", "budget", {path.relative_to(tmp_path).as_posix(): sha256(data).hexdigest()})
    result = import_conversations.run_import(
        lambda method, path, **kwargs: api(client, method, path, **kwargs),
        ChargedExtractor(), tmp_path, DATASET_ID, [S1], "grid-v1", manifest=manifest, budget=Decimal(budget),
    )
    assert events == ["extraction"] * extractions + ["decision"] * decisions
    assert result["error"] == stop
    assert Decimal(result["spent_usd"]) == Decimal(spent)
    assert Decimal(result["unconfirmed_usd"]) == Decimal(unconfirmed)
    assert Decimal(result["spent_usd"]) + Decimal(result["unconfirmed_usd"]) <= Decimal(budget)
    [file] = result["files"]
    for entry in file["records"][decisions:]:
        [assessment] = api(client, "GET", route(entry["record_id"]))["assessments"]
        assert entry["relevance"]["status"] == assessment["status"] == "pending"


@pytest.mark.parametrize(("second_run", "retry_budget"), [
    ("cached", "0.01"),
    ("mixed", "0.01"),
    ("new_policy", "0.01"),
    ("extraction_stop", "0.01"),
    ("extraction_stop", "0.05"),
])
def test_cached_relevance_reimport_with_budget_below_reservation(
    client, relevance_env, tmp_path, monkeypatch, second_run, retry_budget,
):
    folder = tmp_path / SCENARIOS[S1] / "teams"
    folder.mkdir(parents=True)
    digests = {}
    relevance_methods = []
    extraction_estimates = []
    extraction_calls = []
    estimate = Decimal("0.10") if second_run == "extraction_stop" else Decimal(0)

    class Extractor(EmptyExtractor):
        def estimate(self, messages):
            extraction_estimates.append(estimate)
            return estimate

        def complete(self, messages):
            extraction_calls.append(messages)
            return "[]", Decimal("0.08") if estimate else Decimal(0)

    def request(method, path, **kwargs):
        if "/relevance" in path:
            relevance_methods.append(method)
        return api(client, method, path, **kwargs)

    def add_item(name, index):
        path = folder / name
        data = json.dumps({"messages": [{"id": str(index), "body": {"content": CASES[index][0]}}]}).encode()
        path.write_bytes(data)
        digests[path.relative_to(tmp_path).as_posix()] = sha256(data).hexdigest()

    def run(budget):
        return import_conversations.run_import(
            request, Extractor(), tmp_path, DATASET_ID, [S1], "grid-v1",
            manifest=CorpusManifest("cached-budget", "cached-budget", digests), budget=Decimal(budget),
        )

    add_item("01-cached.json", 5)
    first = run("1")
    assert first["status"] == "complete"
    [file] = first["files"]
    [record] = file["records"]
    identifier = record["record_id"]
    assert record["relevance"]["status"] == "completed"

    if second_run == "mixed":
        add_item("00-pending.json", 0)
    if second_run == "extraction_stop":
        add_item("02-pending.json", 0)
    if second_run == "new_policy":
        monkeypatch.setattr(relevance_store, "POLICY_VERSION", "next-policy")
    relevance_methods.clear()
    extraction_estimates.clear()
    extraction_calls.clear()
    retry = run(retry_budget)
    if second_run == "extraction_stop":
        assert extraction_estimates == [Decimal("0.10")]
        assert extraction_calls == []
    assert relevance_methods == ["GET"] * len(digests)
    assert len(relevance_env.calls) == 1
    assert Decimal(retry["spent_usd"]) == Decimal(retry["unconfirmed_usd"]) == 0
    assert retry["status"] == ("complete" if second_run == "cached" else "incomplete")
    assert retry["error"] == (None if second_run == "cached" else "budget_stop")

    for file in retry["files"]:
        [record] = file["records"]
        receipt = record["relevance"]
        stored = api(client, "GET", route(record["record_id"]))["assessments"]
        policy = "next-policy" if second_run == "new_policy" else relevance.POLICY_VERSION
        [current] = [row for row in stored if
                     (row["input_revision"], row["policy_version"]) == (receipt["input_revision"], policy)]
        assert receipt["status"] == current["status"]
        assert receipt["policy_version"] == current["policy_version"]
        if record["record_id"] == identifier:
            assert record["status"] == "reused"
        if second_run == "extraction_stop" and record["record_id"] != identifier:
            assert record["status"] == "unattempted"
        if current["status"] == "completed":
            assert Decimal(receipt["charged_usd"]) == 0
        else:
            assert current["status"] == "pending"


def test_relevance_is_visible_in_source_and_audit_feeds(client, relevance_env, monkeypatch):
    from datetime import UTC, datetime

    monkeypatch.setenv("ULTRAHACK_AUDIT_TOKEN", "relevance-audit")
    run_id = str(uuid4())
    bodies = [CASES[index][0] for index in (3, 10, 8, 1, 5)]
    registered = api(client, "POST", "/api/source-evidence", json={
        "run_id": run_id, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1",
        "model_version": "relevance-api", "scenario_id": S1, "channel": "teams",
        "path": f"{SCENARIOS[S1]}/teams/serving.json", "sha256": "c" * 64, "error": None,
        "records": [
            {"locator": f"/messages/{index}", "conversation": "Operations", "body": body,
             "source_time": f"2027-01-19T13:0{index}:00Z", "source_time_text": None, "metadata": {}}
            for index, body in enumerate(bodies)
        ],
    })
    ids = registered["record_ids"]
    for identifier in ids:
        submit_source_claims(client, run_id, identifier, [])
    before_assessments = datetime.now(UTC).isoformat()
    relevance_env.failure = lambda body, answers: answers.pop("ccc") if body == CASES[1][0] else None
    for identifier in ids[:-1]:
        api(client, "POST", route(identifier), params={"input_revision": registered["relevance"][identifier]})

    scope = {"scenario_id": S1, "projection_id": registered["projection_id"], "valid_at": "2027-01-19T14:00:00Z"}
    assert client.get("/api/source-evidence", params=scope).status_code == 401
    feed = api(client, "GET", "/api/source-evidence", params={**scope, "limit": 4})
    assert feed["next_after"] == feed["records"][-1]["id"]
    last = api(client, "GET", "/api/source-evidence", params={**scope, "after": feed["next_after"]})
    records = {record["id"]: record for record in feed["records"] + last["records"]}
    assert sorted(records) == list(records)
    assert last["next_after"] is None
    assert [records[identifier]["body"] for identifier in ids] == bodies
    assert all(record["interpretations"] == [] for record in records.values())
    assessments = [records[identifier]["relevance"] for identifier in ids]
    assert [item["status"] for item in assessments] == ["completed", "completed", "completed", "failed", "pending"]
    assert assessments[3]["result"] is assessments[4]["result"] is None
    assert assessments[3]["error"] == "invalid_decisions_response"
    assert assessments[0]["result"]["shared_high_impact"] is True
    assert set(assessments[0]["result"]["effective_central"].values()) == {"direct"}
    assert assessments[1]["result"]["cross_region_safety"] is True
    assert assessments[1]["result"]["affected_scope"] == "noord"
    assert assessments[1]["result"]["effective_regional"] == {"noord": "direct", "sud": "direct"}
    assert assessments[2]["result"]["effective_regional"] == {"noord": "none", "sud": "direct"}
    assert assessments[0]["result"]["teams"]["ccp"]["reason"]
    assert assessments[0]["result"]["shared_high_impact_support"]["evidence"]
    assert assessments == [api(client, "GET", route(identifier))["assessments"][0] for identifier in ids]

    historical = api(client, "GET", "/api/source-evidence", params={**scope, "known_at": before_assessments})
    assert {item["relevance"]["status"] for item in historical["records"]} == {"pending"}
    assert all(item["relevance"]["result"] is None for item in historical["records"])
    audit = client.get(f"/api/import-runs/{run_id}/records", headers={"Authorization": "Bearer relevance-audit"},
                       params={"outcome": "empty_response"}).raise_for_status().json()
    assert {entry["record"]["id"]: entry["record"]["relevance"] for entry in audit["records"]} == dict(
        zip(ids, assessments, strict=True))
    assert all(entry["proposals"] == [] and entry["extraction"]["status"] == "accepted" for entry in audit["records"])

    failed_id = ids[3]
    failed_cutoff = {**scope, "known_at": assessments[3]["evaluated_at"]}
    failed_replay = api(client, "GET", "/api/source-evidence", params=failed_cutoff)
    [visible_failure] = [item["relevance"] for item in failed_replay["records"] if item["id"] == failed_id]
    assert visible_failure == assessments[3]

    relevance_env.failure = None
    retry = api(client, "POST", route(failed_id), params={"input_revision": registered["relevance"][failed_id]})
    assert retry["status"] == "completed"
    assert api(client, "GET", "/api/source-evidence", params=failed_cutoff) == failed_replay
    current = api(client, "GET", "/api/source-evidence", params=scope)
    [completed] = [item["relevance"] for item in current["records"] if item["id"] == failed_id]
    assert completed == api(client, "GET", route(failed_id))["assessments"][0]
    assert completed["status"] == "completed" and completed["error"] is None


def submit_source_claims(client, run_id, identifier, candidates):
    prepared = api(client, "GET", f"/api/source-evidence/{identifier}/extraction", params={"run_id": run_id})
    result = api(client, "POST", "/api/claims", json={"source_extraction": {
        "run_id": run_id, "record_id": identifier, "context_ids": [],
        "interpretation_key": prepared["interpretation_key"], "output": json.dumps(candidates), "error": None,
        "max_charge_usd": "0", "charged_usd": "0",
    }})
    assert result["status"] == "accepted"


def test_replay_feeds_attach_relevance_to_published_source_links(client, relevance_env):
    authorized = "michiel.de.smet@elia.example"
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": f"contact:{authorized}", "type": "contact", "aliases": [authorized], "rosters": {S1: {}}},
    ]}).raise_for_status()
    statements = ["220.142 failed. Equipment incident opened.", "220.142 is out_of_service."]
    bodies = [f"{CASES[10][0]}\n{statement}" for statement in statements] + [CASES[5][0]]
    relevance_env.cases += tuple((body, *CASES[10][1:]) for body in bodies[:2])
    run_id = str(uuid4())
    upload = api(client, "POST", "/api/source-evidence", json={
        "run_id": run_id, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1",
        "model_version": "relevance-api", "scenario_id": S1, "channel": "teams",
        "path": f"{SCENARIOS[S1]}/teams/replay.json", "sha256": "d" * 64, "error": None,
        "records": [
            {"locator": f"/messages/{index}", "conversation": "Operations", "body": body,
             "source_time": f"2027-01-19T13:0{index}:00Z", "source_time_text": None,
             "metadata": {"attribution": {"sender": authorized}}}
            for index, body in enumerate(bodies)
        ],
    })
    incident_id, fact_id, unused_id = upload["record_ids"]
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "circuit:report", "type": "circuit", "aliases": ["220.142"],
         "from_station_id": "station:north", "to_station_id": "station:north", "kind": {"record_id": unused_id}},
    ]}).raise_for_status()
    occurrence = {"kind": "occurrence", "name": "equipment_failure", "occurrence_state": "open"}
    fact_claim = {"kind": "property", "name": "operating_status", "value": "out_of_service"}
    for index, (identifier, candidate) in enumerate(((incident_id, occurrence), (fact_id, fact_claim))):
        submit_source_claims(client, run_id, identifier, [
            {**candidate, "modality": "asserted", "subject": "220.142", "evidence": statements[index], "line": 2},
        ])
    submit_source_claims(client, run_id, unused_id, [])
    for identifier in upload["record_ids"]:
        api(client, "POST", route(identifier), params={"input_revision": upload["relevance"][identifier]})

    scope = {"scenario_id": S1, "projection_id": upload["projection_id"], "valid_at": "2027-01-19T14:00:00Z"}
    assert client.get("/api/incidents", params=scope).status_code == 401
    incidents = api(client, "GET", "/api/incidents", params=scope)
    assert len(incidents["incidents"]) == 1, incidents["decisions"]
    [opened] = incidents["incidents"]
    assert opened["trigger"]["evidence"]["record_id"] == incident_id
    diagram_nodes = {node["id"]: node for group in opened["site"]["groups"] for node in group["nodes"]}
    assert diagram_nodes["circuit:report"]["kind"] == {"record_id": unused_id}
    assert api(client, "GET", route(unused_id))["assessments"][0]["status"] == "completed"
    by_record = incidents["relevance_by_record_id"]
    assert set(by_record) == {
        decision["report"]["evidence"]["record_id"] for decision in incidents["decisions"]
    }
    assert by_record[incident_id] == api(client, "GET", route(incident_id))["assessments"][0]
    assert by_record[incident_id]["result"]["effective_regional"] == {"noord": "direct", "sud": "direct"}

    facts = client.get("/api/facts", params=scope).raise_for_status().json()
    [fact] = facts["facts"]
    claim_id = fact["claim_id"]
    assert (fact["subject_id"], fact["value"]) == ("circuit:report", "out_of_service")
    summary = facts["relevance_by_claim_id"][claim_id]
    assert summary["status"] == "completed"
    assert summary["result"]["effective_central"] == dict.fromkeys(TEAMS[:3], "direct")
    assert summary["result"]["effective_regional"] == {"noord": "direct", "sud": "direct"}
    assert "context" not in summary and "cross_region_safety_support" not in summary["result"]
    assert all(set(team) == {"level"} for team in summary["result"]["teams"].values())
    keyed = client.get(f"/api/facts/{fact['fact_key']}", params=scope).raise_for_status().json()
    assert keyed["fact"]["claim_id"] == claim_id
    assert keyed["relevance_by_claim_id"][claim_id] == summary
    assert client.get("/api/facts", params={**scope, "fact_key": fact["fact_key"],
                      "known_at": keyed["knowledge_time"]}).raise_for_status().json() == keyed
    claim = client.get(f"/api/claims/{claim_id}").raise_for_status().json()
    assert claim["relevance"] == summary

    unlinked_claim = client.post("/api/claims", json={
        "scenario_id": S1, "projection_id": scope["projection_id"], "config_version": "grid-v1",
        "subject": "220.142", "property": "operating_status", "value": "in_service",
        "source_id": "unlinked-report", "observed_at": "2027-01-19T13:03:00Z",
        "recorded_at": keyed["knowledge_time"], "provenance": claim["provenance"],
    }).raise_for_status().json()["claim"]
    unlinked = client.get(f"/api/claims/{unlinked_claim['id']}").raise_for_status().json()
    assert unlinked["provenance"] == claim["provenance"]
    assert "relevance" not in unlinked
    keyed = client.get(f"/api/facts/{fact['fact_key']}", params=scope).raise_for_status().json()
    assert keyed["fact"]["claim_id"] == unlinked_claim["id"]
    assert keyed["relevance_by_claim_id"] == {claim_id: summary}


def test_press_feed_distinguishes_pending_failed_and_completed_all_none(client, relevance_env):
    profile = (Path(__file__).resolve().parents[1] / "data/ontology/grid-v3.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    title = "Correction to the press briefing link"
    body = f"Press release\nElia (synthetic)\nLanguage: en\n{title}\nUse the updated meeting link."
    relevance_env.cases += ((body, *CASES[5][1:]),)
    run_id = str(uuid4())
    uploaded = api(client, "POST", "/api/source-evidence", json={
        "run_id": run_id, "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v3",
        "model_version": "relevance-api", "scenario_id": S1, "channel": "press",
        "path": f"{SCENARIOS[S1]}/press/1400_published_briefing.docx", "sha256": "e" * 64, "error": None,
        "records": [{"locator": "word/document.xml", "conversation": "Press", "body": body,
                     "source_time": "2027-01-19T14:00:00Z", "source_time_text": None,
                     "metadata": {"source_kind": "document"}}],
    })
    [identifier] = uploaded["record_ids"]
    submit_source_claims(client, run_id, identifier, [])
    scope = {"scenario_id": S1, "projection_id": uploaded["projection_id"], "valid_at": "2027-01-19T14:00:00Z"}

    def read_press(**clocks):
        response = client.get("/api/facts", params={**scope, **clocks, "include_press": True}).raise_for_status().json()
        [press] = response["press_updates"]
        return press

    pending = read_press()
    assert (pending["id"], pending["title"], pending["status"]) == (identifier, title, "sent")
    assert pending["relevance"]["status"] == "pending" and pending["relevance"]["result"] is None
    assessment_input = {"input_revision": uploaded["relevance"][identifier]}
    relevance_env.failure = lambda _body, answers: answers.pop("ccc")
    api(client, "POST", route(identifier), params=assessment_input)
    failed = read_press()
    assert failed["relevance"]["status"] == "failed" and failed["relevance"]["result"] is None
    assert failed["relevance"]["error"] == "invalid_decisions_response"
    failed_cutoff = {"known_at": failed["relevance"]["evaluated_at"]}
    assert read_press(**failed_cutoff) == failed
    relevance_env.failure = None
    api(client, "POST", route(identifier), params=assessment_input)
    completed = read_press()
    assert completed["relevance"]["status"] == "completed"
    assert completed["relevance"]["result"]["teams"] == dict.fromkeys(TEAMS, {"level": "none"})
    assert read_press(**failed_cutoff) == failed
    assert {key: value for key, value in completed.items() if key != "relevance"} == {
        key: value for key, value in pending.items() if key != "relevance"
    }
    assert "press_updates" not in client.get("/api/facts", params=scope).raise_for_status().json()
