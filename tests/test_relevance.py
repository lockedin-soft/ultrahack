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

    def create(self, **request):
        self.calls.append(request)
        validated = CreateDecisionRequest.model_validate({k: request[k] for k in ("input", "model", "questions")})
        assert set(validated.questions) == {*TEAMS, "affected_scope", "shared_high_impact", "cross_region_safety"}
        assert request["api_version"] == "v1beta"
        item = json.loads(request["input"])["item"]
        body = item["body"]
        levels, shared, scope, safety, _ = next(case[1:] for case in CASES if case[0] == body)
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
        return CreateDecisionResponse(answers=answers)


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
    assert api(client, "POST", item_route, params={"input_revision": revision}) == initial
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
    assert registration["relevance"][identifier] == pending["input_revision"]
    monkeypatch.delenv("ULTRAHACK_DECISIONS_API_KEY")
    assert api(client, "POST", path, params=params) == pending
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
            assert api(client, "POST", path, params=params) == pending
        finally:
            finish.set()
        completed = first.result(timeout=5)
    assert completed["status"] == "completed"
    assert len(relevance_env.calls) == 1
    relevance_env.failure = None
    monkeypatch.setattr(relevance_store, "POLICY_VERSION", "next-policy")
    assert api(client, "POST", "/api/source-evidence", json=upload)["record_ids"] == [identifier]
    successor = api(client, "POST", path, params=params)
    assert successor["status"] == "completed" and successor["policy_version"] == "next-policy"
    assert api(client, "GET", path)["assessments"] == [successor, completed]

    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:road", "type": "station", "aliases": ["public road"], "region": "Flanders"},
    ]}).raise_for_status()
    registration = api(client, "POST", "/api/source-evidence", json=upload)
    new_revision = registration["relevance"][identifier]
    assert new_revision != successor["input_revision"]
    revised = api(client, "POST", path, params={"input_revision": new_revision})
    assert revised["status"] == "completed" and revised["policy_version"] == successor["policy_version"]
    assert api(client, "GET", path)["assessments"] == [revised, successor, completed]


def test_decisions_sdk_sends_single_v1beta_request(monkeypatch):
    native_client = genai.Client
    calls = []

    def provider(request):
        calls.append(request)
        payload = json.loads(request.content)
        assert payload["model"] == relevance.MODEL
        assert set(payload["questions"]) == {*TEAMS, "affected_scope", "shared_high_impact", "cross_region_safety"}
        assert json.loads(payload["input"])["item"]["body"] == CASES[5][0]
        selected = dict.fromkeys(TEAMS, "none") | {"affected_scope": "unknown", "shared_high_impact": "no",
                                                   "cross_region_safety": "no"}
        answers = {name: {"type": "choice", "choice": selected[name], "confidence": 1,
                          "probabilities": {option: int(option == selected[name]) for option in question["criteria"]}}
                   for name, question in payload["questions"].items()}
        return httpx.Response(200, json={"answers": answers})

    def client(**kwargs):
        kwargs["http_options"]["base_url"] = "https://provider.invalid"
        kwargs["http_options"]["httpx_client"] = httpx.Client(transport=httpx.MockTransport(provider))
        return native_client(**kwargs)

    monkeypatch.setattr(genai, "Client", client)
    result, error = relevance.evaluate({"body": CASES[5][0], "locator": "/messages/0", "metadata": {}},
                                       {}, relevance.POLICY_VERSION, "stub")
    assert error is None
    assert {team: data["level"] for team, data in result["teams"].items()} == dict.fromkeys(TEAMS, "none")
    [request] = calls
    assert request.method == "POST" and request.url.path == "/v1beta/decisions"
