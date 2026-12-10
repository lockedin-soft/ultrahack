import json
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from shutil import copyfile

import pytest
import yaml

from backend import grid_dataset
from backend.app import claims
from backend.import_dataset import SCENARIOS

ROOT = Path(__file__).resolve().parents[1]
ONTOLOGY = ROOT / "data" / "ontology"
DATASET = ROOT / "data" / "1_dataset_for_teams"
VERSION = "grid-v1"
WINTER = "SYN-2027-S1"
FIRE = "SYN-2027-S2"
CYBER = "SYN-2027-S3"
START = datetime(2027, 1, 19, 15, tzinfo=UTC)
BASTOGNE = "Bastogne 220 kV"
INFRA = "koenraad.verbist@elia.example"
PEER = "bart.vanderlinden@elia.example"
TRANSMISSION = "thomas.lemaire@elia.example"
MANAGER = "hilde.vanroose@elia.example"


def _time(seconds):
    return (START + timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")


def _load(profile=None):
    command = [sys.executable, "-m", "backend.grid_dataset"]
    if profile is not None:
        command.extend(["--profile", str(profile)])
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def _post(client, scenario, value, *, at=0, known=None, source=INFRA, reference=BASTOGNE,
          prop="operating_status", version=VERSION, **fields):
    return client.post("/api/claims", json={
        "scenario_id": scenario, "config_version": version, "subject_ref": reference,
        "property": prop, "value": value, "source_id": source, "observed_at": _time(at),
        "recorded_at": _time(at if known is None else known), **fields,
    }).raise_for_status().json()


def _scope(projection, scenario, valid=3600, known=3600):
    return {"projection_id": projection, "scenario_id": scenario, "valid_at": _time(valid), "known_at": _time(known)}


def _fact(client, projection, scenario, *, key="station:328.operating_status", **clocks):
    return client.get(f"/api/facts/{key}", params=_scope(projection, scenario, **clocks)).raise_for_status().json()


def _tasks(client, projection, scenario, **clocks):
    return client.get("/api/tasks", params=_scope(projection, scenario, **clocks)).raise_for_status().json()["tasks"]


def test_supplied_references_and_three_scenario_replay(client):
    client.get("/readyz").raise_for_status()
    bundle = _load()
    assert bundle["config_version"] == VERSION
    projection = bundle["projection_id"]
    fixture = json.loads((ONTOLOGY / "scenario-claims.json").read_text())
    expected = {
        WINTER: ("station:328", "restricted", "icing", INFRA),
        FIRE: ("station:1590", "out_of_service", "transformer_fire", "michiel.de.smet@elia.example"),
        CYBER: ("station:190", "out_of_service", "service_interruption", "kristof.aerts@elia.example"),
    }
    submissions = {}
    for payload in fixture:
        scenario = payload["scenario_id"]
        subject, status, event, source = expected[scenario]
        prop = payload["property"]
        value = {"operating_status": status, "incident_event": event}[prop]
        submission = client.post("/api/claims", json=payload).raise_for_status().json()
        report = submission["claim"]
        valid_at, known_at = report["observed_at"], report["known_at"]
        key = f"{subject}.{prop}"
        assert submission["fact_key"] == key
        result = client.get(f"/api/facts/{key}", params={
            "projection_id": projection, "scenario_id": scenario, "valid_at": valid_at, "known_at": known_at,
        }).raise_for_status().json()
        assert result["fact"]["value"] == value
        assert result["fact"]["claim_id"] == report["id"]
        assert result["fact"]["observed_at"] == valid_at
        assert result["fact"]["known_at"] == known_at
        assert result["fact"]["configuration_version"] == VERSION
        assert result["evidence"] == [report]
        assert report["source_id"] == source
        source_file = ROOT / report["provenance"]["file"]
        assert source_file.relative_to(DATASET).parts[0].startswith(f"{scenario}_")
        assert source_file.is_file()
        submissions[scenario, prop] = report
    assert set(submissions) == {(s, p) for s in expected for p in ("operating_status", "incident_event")}

    # The same reference is a different operational fact in each scenario.
    for scenario, value in [(WINTER, "restricted"), (FIRE, "in_service"), (CYBER, "out_of_service")]:
        scoped_report = _post(client, scenario, value, at=3000)["claim"]
        result = _fact(client, projection, scenario)
        earlier = [submissions[WINTER, "operating_status"]] if scenario == WINTER else []
        assert result["fact"]["value"] == value
        assert result["evidence"] == [*earlier, scoped_report]
        assert result["conflicts"] == []
        assert _tasks(client, projection, scenario) == []  # No exercise obligations in the shipped profile.

    for ref, resolution, candidates in [
        ("Bastogne", "ambiguous", {"station:327", "station:328"}), ("missing-asset", "unmatched", set()),
    ]:
        unresolved = _post(client, "unresolved", "out_of_service", reference=ref)
        assert unresolved["fact_key"] is None
        report = client.get(f"/api/claims/{unresolved['claim']['id']}").raise_for_status().json()
        assert report["resolution"] == resolution
        assert set(report["candidate_ids"]) == candidates
        assert report["source_id"] == INFRA
    for subject in ("station:327", "station:328"):
        result = _fact(client, projection, "unresolved", key=f"{subject}.operating_status")
        assert (result["fact"], result["evidence"]) == (None, [])

    contact = _post(client, WINTER, "available", reference="Koenraad Verbist", prop="contact_availability")
    assert contact["fact_key"] == f"contact:{INFRA}.contact_availability"
    circuit = _post(client, FIRE, "out_of_service", reference="380.231")
    assert circuit["fact_key"] == "circuit:214-841.operating_status"


def test_dataset_policy_boundaries_and_bitemporal_retraction(client, monkeypatch):
    projection = _load()["projection_id"]
    for prop, base, comparison, boundary in [
        ("operating_status", "in_service", "out_of_service", 900),
        ("interrupted_load_mw", 100, 111, 300),
    ]:
        for offset in (-1, 0, 1):
            scenario = f"{prop}-{offset}"
            one = _post(client, scenario, base, prop=prop)["claim"]
            two = _post(client, scenario, comparison, prop=prop, at=boundary + offset, source=PEER)["claim"]
            result = _fact(client, projection, scenario, key=f"station:328.{prop}")
            assert [{side["id"] for side in conflict["sides"]} for conflict in result["conflicts"]] == (
                [{one["id"], two["id"]}] if offset <= 0 else []
            )
    for value, should_conflict in [(109.9, False), (110, False), (110.1, True)]:
        scenario = f"tolerance-{value}"
        _post(client, scenario, 100, prop="interrupted_load_mw")
        _post(client, scenario, value, prop="interrupted_load_mw", source=PEER)
        assert bool(_fact(client, projection, scenario, key="station:328.interrupted_load_mw")["conflicts"]) is should_conflict

    original = _post(client, WINTER, "in_service")["claim"]
    late = _post(client, WINTER, "restricted", at=60, known=180)["claim"]
    for valid, known in [(59, 180), (60, 179)]:
        past = _fact(client, projection, WINTER, valid=valid, known=known)
        assert past["fact"]["claim_id"] == original["id"]
        assert past["evidence"] == [original]
    visible = _fact(client, projection, WINTER, valid=60, known=180)
    assert visible["fact"]["claim_id"] == late["id"]
    assert visible["evidence"] == [original, late]
    monkeypatch.setattr(claims, "utc_now", lambda: START + timedelta(seconds=240))
    client.post(f"/api/claims/{late['id']}/retract", json={"reason": "Exercise report withdrawn"}).raise_for_status()
    before = _fact(client, projection, WINTER, valid=60, known=239)
    after = _fact(client, projection, WINTER, valid=60, known=240)
    assert before["fact"] == visible["fact"]
    assert before["evidence"] == visible["evidence"]
    assert after["fact"]["claim_id"] == original["id"]
    assert after["evidence"] == [original, {**late, "retracted_at": _time(240)}]


def test_operator_gates_exercise_task_and_rebuild_preserves_history(client, monkeypatch, tmp_path):
    # This rule exercises the engine; it is not operational or regulatory policy.
    config = yaml.safe_load((ONTOLOGY / "grid-v1.yaml").read_text())
    config["version"] = version = "grid-task-exercise"
    config["task_rules"] = {"review": {
        "trigger": {"kind": "duration", "property": "operating_status", "duration_seconds": 60},
        "condition": {"equals": "out_of_service", "requires_no_open_conflict": True},
        "action": {"kind": "create_task", "title": "Review exercise report", "deadline_seconds": 120},
    }}
    profile = tmp_path / "exercise.yaml"
    profile.write_text(yaml.safe_dump(config))
    projection = _load(profile)["projection_id"]

    original = _post(client, WINTER, "out_of_service", version=version)["claim"]
    peer = _post(client, WINTER, "in_service", version=version, source=PEER, at=10)["claim"]
    initial, = _fact(client, projection, WINTER)["conflicts"]
    assert {side["id"] for side in initial["sides"]} == {original["id"], peer["id"]}
    for source, at in [(TRANSMISSION, 20), (MANAGER, 30)]:
        _post(client, WINTER, "out_of_service", version=version, source=source, at=at)
        assert initial in _fact(client, projection, WINTER)["conflicts"]
    correction = _post(client, WINTER, "in_service", version=version, at=15, known=40,
                       corrects_claim_id=original["id"])["claim"]
    reviewed = _fact(client, projection, WINTER)
    assert len(reviewed["evidence"]) == 5
    assert {r["id"] for r in reviewed["evidence"]} >= {original["id"], correction["id"], peer["id"]}
    assert all(c["status"] == "open" for c in reviewed["conflicts"])
    by_id = {c["id"]: c for c in reviewed["conflicts"]}
    assert next(side for side in by_id[initial["id"]]["sides"] if side["id"] == original["id"])["active"] is False
    assert any({side["id"] for side in conflict["sides"]} == {correction["id"], reviewed["fact"]["claim_id"]}
               for conflict in reviewed["conflicts"])
    ranks = {side["source_id"]: side["authority_rank"] for c in reviewed["conflicts"] for side in c["sides"]}
    assert ranks[MANAGER] > ranks[TRANSMISSION] == ranks[INFRA]

    def evaluate(scenario, valid, known):
        response = client.post("/api/tasks/evaluate", params=_scope(projection, scenario, valid, known))
        return response.raise_for_status().json()["created"]

    assert evaluate(WINTER, 90, 90) == 0
    for scenario in (FIRE, CYBER):
        evidence = _post(client, scenario, "out_of_service", version=version)["claim"]
        assert evaluate(scenario, 59, 90) == 0
        assert evaluate(scenario, 60, 90) == 1
        task, = _tasks(client, projection, scenario)
        assert task["claim_id"] == evidence["id"]
        assert datetime.fromisoformat(task["due_at"]) == START + timedelta(seconds=180)
        state = _fact(client, projection, scenario)
        assert state["evidence"] == [evidence]
        assert not state["conflicts"]
        if scenario == FIRE:
            _post(client, scenario, "in_service", version=version, source=PEER, at=30, known=100)
            assert _tasks(client, projection, scenario) == [task]
    assert _tasks(client, projection, WINTER) == []

    monkeypatch.setattr(claims, "utc_now", lambda: START + timedelta(seconds=150))
    for conflict in reviewed["conflicts"]:
        client.post(f"/api/facts/station:328.operating_status/conflicts/{conflict['id']}/resolve", json={
            "projection_id": projection, "scenario_id": WINTER, "operator_id": "exercise-operator",
            "valid_at": _time(120), "reason": "Reviewed both exercise reports",
        }).raise_for_status()
    assert evaluate(WINTER, 119, 150) == 0
    assert evaluate(WINTER, 120, 149) == 0
    assert evaluate(WINTER, 120, 150) == 1
    assert evaluate(WINTER, 121, 151) == 0
    old_task, = _tasks(client, projection, WINTER)
    old = _fact(client, projection, WINTER)
    assert old["fact"]["label"] == "reported"
    assert all(c["status"] == "resolved" and c["resolution"]["operator_id"] == "exercise-operator"
               for c in old["conflicts"])

    config["version"] = "grid-task-rebuild"
    config["task_rules"]["review"]["condition"]["requires_no_open_conflict"] = False
    config["task_rules"]["review"]["action"]["deadline_seconds"] = 240
    policy = config["policies"]["authority"]
    manager_role = policy["source_roles"][MANAGER]
    policy["role_ranks"][manager_role] += 100
    loaded = client.post("/api/configurations", json={"yaml": yaml.safe_dump(config)}).raise_for_status().json()
    assert _fact(client, projection, WINTER) == old
    monkeypatch.setattr(claims, "utc_now", lambda: START + timedelta(seconds=300))
    rebuilt = client.post("/api/rebuild", json={
        "config_version": config["version"], "source_config_version": version, "scenario_id": WINTER,
    }).raise_for_status().json()
    new_projection = rebuilt["projection_id"]
    assert new_projection not in {loaded["projection_id"], projection}
    assert rebuilt["rebuilt_claims"] == 5
    new = _fact(client, new_projection, WINTER)
    assert new["fact"]["configuration_version"] == config["version"]
    assert new["evidence"] == old["evidence"]
    assert {c["status"] for c in new["conflicts"]} == {"open"}
    assert {s["authority_rank"] for c in new["conflicts"] for s in c["sides"] if s["source_id"] == MANAGER} == {
        ranks[MANAGER] + 100,
    }
    new_task, = _tasks(client, new_projection, WINTER)
    assert new_task["id"] != old_task["id"]
    assert datetime.fromisoformat(new_task["due_at"]) - datetime.fromisoformat(old_task["due_at"]) == timedelta(seconds=120)
    assert _fact(client, projection, WINTER) == old
    assert _tasks(client, projection, WINTER) == [old_task]
    assert _fact(client, new_projection, FIRE)["evidence"] == []
    assert _tasks(client, new_projection, FIRE) == []


@pytest.mark.parametrize("invalid", ["true", 1, None])
def test_conflict_gate_rejects_nonboolean_condition(client, invalid):
    config = yaml.safe_load((ONTOLOGY / "grid-v1.yaml").read_text())
    config["task_rules"] = {"review": {
        "trigger": {"kind": "occurrence", "property": "operating_status"},
        "condition": {"equals": "out_of_service", "requires_no_open_conflict": invalid},
        "action": {"kind": "create_task", "title": "Review exercise report", "deadline_seconds": 120},
    }}
    result = client.post("/api/configurations", json={"yaml": yaml.safe_dump(config)})
    assert result.status_code == 422, result.text
    assert "requires_no_open_conflict" in result.json()["detail"]


@pytest.fixture
def pinned_reference_root(tmp_path, monkeypatch):
    for relative in (
        "grid/stations.csv", "grid/circuits.csv",
        *(f"{folder}/roster_crisis_contacts.csv" for folder in SCENARIOS.values()),
    ):
        destination = tmp_path / relative
        destination.parent.mkdir(exist_ok=True)
        copyfile(DATASET / relative, destination)
    monkeypatch.setattr(grid_dataset, "_DEFAULT_DATASET", tmp_path)
    monkeypatch.setattr(sys, "argv", ["grid_dataset"])
    return tmp_path


def test_archived_roster_cannot_enter_the_supplied_world(client, pinned_reference_root, capsys):
    archived = pinned_reference_root / "SYN-2026-S0_archived" / "roster_crisis_contacts.csv"
    archived.parent.mkdir()
    archived.write_text(
        "name,role,crisis_cell,organisation,email,phone,label\n"
        "Archived Contact,Operator,Previous exercise,Elia,archived@example.test,,fictional\n",
    )
    grid_dataset.main()
    bundle = json.loads(capsys.readouterr().out)
    assert bundle["loaded"] == 4339
    result = _post(client, FIRE, "available", reference="Archived Contact", prop="contact_availability")
    assert result["claim"]["resolution"] == "unmatched" and result["fact_key"] is None


@pytest.mark.parametrize("relative", [
    "grid/stations.csv", "SYN-2027-S2_Substation_fire_380kV/roster_crisis_contacts.csv",
])
def test_reference_digests_are_checked_before_registration(client, pinned_reference_root, capsys, relative):
    file = pinned_reference_root / relative
    file.write_bytes(file.read_bytes() + b"\n")
    with pytest.raises(SystemExit) as exc:
        grid_dataset.main()
    assert exc.value.code != 0
    assert f"reference digest mismatch: {relative}" in capsys.readouterr().err
    assert client.get(f"/api/configurations/{VERSION}").status_code == 404
