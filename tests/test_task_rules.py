from datetime import UTC, datetime, timedelta

import pytest

from backend.app import claims


PROFILE = """\
version: rules-v1
things: {}
roles:
  reviewer: {}
properties:
  status: {datatype: enum, values: [ready, stopped]}
policies:
  conflict_window_minutes: 15
  freshness_minutes: {status: 60}
  tolerances: {}
  authority: {unmapped_rank: 0, role_ranks: {}, source_roles: {}}
task_rules:
  inspect:
    trigger: {kind: duration, property: status, duration_seconds: 60}
    condition: {equals: ready}
    action: {kind: create_task, title: Inspect item, deadline_seconds: 120, assignee_role: reviewer}
"""
OCCURRENCE = PROFILE.replace("kind: duration, property: status, duration_seconds: 60", "kind: occurrence, property: status")
START = datetime(2026, 1, 1, tzinfo=UTC)


def _time(seconds):
    return (START + timedelta(seconds=seconds)).isoformat()


def _profile(client, yaml=PROFILE, version="rules-v1"):
    result = client.post("/api/configurations", json={"yaml": yaml}).raise_for_status().json()
    client.post("/api/reference-records", json={"config_version": version, "records": [
        {"id": "item-1", "reference": "shared-item", "aliases": ["duplicate"]},
        {"id": "item-2", "aliases": ["duplicate"]},
    ]}).raise_for_status()
    return result["projection_id"]


def _claim(client, at, *, scenario="one", value="ready", known=None, reference="shared-item"):
    return client.post("/api/claims", json={
        "scenario_id": scenario, "config_version": "rules-v1", "property": "status",
        "subject_ref": reference, "value": value, "source_id": "test-source", "observed_at": _time(at),
        "recorded_at": _time(at if known is None else known),
    }).raise_for_status().json()["claim"]


def _query(client, projection, at, *, known=None, scenario="one", due=None):
    params = {"projection_id": projection, "scenario_id": scenario,
              "valid_at": _time(at), "known_at": _time(at if known is None else known)}
    if due is not None:
        params["due_by"] = _time(due)
    return client.get("/api/tasks", params=params).raise_for_status().json()


def _evaluate(client, projection, at, *, known=None, scenario="one"):
    return client.post("/api/tasks/evaluate", params={
        "projection_id": projection, "scenario_id": scenario,
        "valid_at": _time(at), "known_at": _time(at if known is None else known),
    }).raise_for_status().json()["created"]


def test_occurrence_persists_task_with_provenance_and_scenario_isolation(client):
    projection = _profile(client, OCCURRENCE)
    _claim(client, -2, value="stopped")
    _claim(client, -1, reference="missing")
    _claim(client, 0, reference="duplicate")
    assert _query(client, projection, 0)["tasks"] == []

    evidence = _claim(client, 1, known=10)
    _claim(client, 2, known=11)  # same qualifying run, not a second task
    assert _query(client, projection, 20, known=9)["tasks"] == []
    assert _query(client, projection, 0, known=20)["tasks"] == []
    result = _query(client, projection, 20)
    task, = result["tasks"]
    assert result["config_version"] == "rules-v1"
    assert task["rule_id"] == "inspect"
    assert task["title"] == "Inspect item"
    assert task["assignee_role"] == "reviewer"
    assert task["claim_id"] == evidence["id"]
    assert task["subject_id"] == "item-1"
    assert datetime.fromisoformat(task["triggered_at"]) == START + timedelta(seconds=1)
    assert datetime.fromisoformat(task["known_at"]) == START + timedelta(seconds=10)
    assert datetime.fromisoformat(task["due_at"]) == START + timedelta(seconds=121)
    assert _evaluate(client, projection, 20, scenario="two") == 0
    assert _query(client, projection, 20, scenario="two")["tasks"] == []
    other = _claim(client, 1, known=10, scenario="two")
    other_task, = _query(client, projection, 20, scenario="two")["tasks"]
    assert other_task["claim_id"] == other["id"]
    assert other_task["id"] != task["id"]
    assert _query(client, projection, 20)["tasks"] == [task]


def test_duration_and_deadline_boundaries_and_reset(client):
    projection = _profile(client)
    _claim(client, -120)
    _claim(client, -61, value="stopped")  # an earlier run lasted only 59 seconds
    start = _claim(client, 0)
    _claim(client, 30)  # confirming the same value doesn't restart duration

    assert _evaluate(client, projection, 59, known=60) == 0
    assert _query(client, projection, 60)["tasks"] == []  # reads never create tasks
    assert _evaluate(client, projection, 60) == 1
    task, = _query(client, projection, 60)["tasks"]
    assert task["claim_id"] == start["id"]
    assert datetime.fromisoformat(task["triggered_at"]) == START + timedelta(seconds=60)
    assert datetime.fromisoformat(task["due_at"]) == START + timedelta(seconds=180)
    assert _evaluate(client, projection, 61) == 0
    assert _query(client, projection, 61, due=179)["tasks"] == []
    assert _query(client, projection, 61, due=180)["tasks"] == [task]
    assert _query(client, projection, 61, due=181)["tasks"] == [task]

    _claim(client, 70, value="stopped")
    next_run = _claim(client, 100)
    # The next report advances observation time; the new task still uses the configured boundary.
    _claim(client, 161, value="stopped")
    first, second = _query(client, projection, 161)["tasks"]
    assert first == task
    assert second["claim_id"] == next_run["id"]
    assert datetime.fromisoformat(second["triggered_at"]) == START + timedelta(seconds=160)
    assert datetime.fromisoformat(second["due_at"]) == START + timedelta(seconds=280)


def test_duration_respects_knowledge_cutoff_and_preserves_issued_tasks(client, monkeypatch):
    projection = _profile(client)
    evidence = _claim(client, 0, known=40)
    assert _evaluate(client, projection, 60, known=39) == 0
    assert _evaluate(client, projection, 60, known=70) == 1
    assert _query(client, projection, 60, known=69)["tasks"] == []
    issued, = _query(client, projection, 60, known=70)["tasks"]
    other = _claim(client, 0, known=40, scenario="two")
    monkeypatch.setattr(claims, "utc_now", lambda: START + timedelta(seconds=75))
    for claim in (other, evidence):
        client.post(f"/api/claims/{claim['id']}/retract").raise_for_status()
    assert _evaluate(client, projection, 76, scenario="two") == 0
    assert _query(client, projection, 76, scenario="two")["tasks"] == []
    assert _query(client, projection, 60, known=70)["tasks"] == [issued]
    assert _query(client, projection, 76)["tasks"] == [issued]


@pytest.mark.parametrize(("correction_at", "fires"), [(0, False), (59, False), (61, True)])
def test_duration_uses_corrected_observation_timeline(client, correction_at, fires):
    projection = _profile(client)
    original = _claim(client, 0)
    client.post("/api/claims", json={
        "scenario_id": "one", "config_version": "rules-v1", "property": "status",
        "subject_ref": "shared-item", "value": "stopped", "source_id": "test-source",
        "observed_at": _time(correction_at), "recorded_at": _time(80), "corrects_claim_id": original["id"],
    }).raise_for_status()
    _evaluate(client, projection, 90)
    tasks = _query(client, projection, 90)["tasks"]
    if fires:
        task, = tasks
        assert task["claim_id"] == original["id"]
        assert datetime.fromisoformat(task["triggered_at"]) == START + timedelta(seconds=60)
    else:
        assert tasks == []


def test_rebuild_changes_rules_only_in_the_new_projection(client, monkeypatch):
    original = _profile(client, OCCURRENCE)
    first_evidence = _claim(client, 1)
    replacement_evidence = _claim(client, 2, value="stopped")
    _claim(client, 1, scenario="two", value="stopped")
    old_task, = _query(client, original, 20)["tasks"]
    assert old_task["claim_id"] == first_evidence["id"]
    monkeypatch.setattr(claims, "utc_now", lambda: START + timedelta(seconds=50))
    registered = _profile(client, OCCURRENCE.replace("rules-v1", "rules-v2")
                          .replace("equals: ready", "equals: stopped").replace("deadline_seconds: 120", "deadline_seconds: 20"),
                          "rules-v2")
    assert _query(client, registered, 100)["tasks"] == []
    assert _query(client, original, 100)["tasks"] == [old_task]

    rebuild = client.post("/api/rebuild", json={
        "scenario_id": "one", "config_version": "rules-v2", "source_config_version": "rules-v1",
    }).raise_for_status().json()
    new_projection = rebuild["projection_id"]
    assert _query(client, new_projection, 100, known=49)["tasks"] == []
    result = _query(client, new_projection, 100)
    new_task, = result["tasks"]
    assert result["config_version"] == "rules-v2"
    assert new_task["id"] != old_task["id"]
    assert new_task["claim_id"] == replacement_evidence["id"]
    assert datetime.fromisoformat(new_task["due_at"]) == START + timedelta(seconds=22)
    assert _query(client, new_projection, 100, scenario="two")["tasks"] == []
    assert _query(client, original, 20)["tasks"] == [old_task]
    assert _query(client, original, 100)["tasks"] == [old_task]


@pytest.mark.parametrize(("fragment", "replacement", "detail"), [
    ("kind: duration", "kind: script", "trigger"),
    (", duration_seconds: 60", "", "duration_seconds"),
    ("duration_seconds: 60", "duration_seconds: -1", "duration_seconds"),
    ("duration_seconds: 60", "duration_seconds: true", "duration_seconds"),
    ("duration_seconds: 60", "duration_seconds: .inf", "duration_seconds"),
    ("duration_seconds: 60", "duration_seconds: 86400000000000", "duration_seconds"),
    (", deadline_seconds: 120", "", "deadline_seconds"),
    ("deadline_seconds: 120", "deadline_seconds: 0.1", "deadline_seconds"),
    ("equals: ready", "equals: absent", "condition.equals"),
    ("equals: ready", "expression: ready", "condition"),
    ("equals: ready", "equals: {field: ready}", "condition.equals"),
    ("property: status", "property: other", "trigger.property"),
    ("assignee_role: reviewer", "assignee_role: unknown", "assignee_role"),
    ("assignee_role: reviewer", "assignee_role: [reviewer]", "assignee_role"),
    ("assignee_role: reviewer", "recipient: reviewer", "unsupported settings"),
    ("kind: create_task", "kind: notify", "create_task"),
    ("title: Inspect item", 'title: "\\x65val(x)"', "executable YAML"),
    ("title: Inspect item", "title: !!python/object:example {}", "executable YAML"),
    ("title: Inspect item", "title: First, title: Second", "duplicate YAML mapping key"),
    ("{equals: ready}", "&cycle {equals: *cycle}", "YAML aliases"),
    ("{equals: ready}", "{<<: {equals: ready}}", "YAML merge keys"),
    ("{equals: ready}", "!!map ready", "mapping tag requires a mapping"),
])
def test_invalid_task_rules_are_rejected(client, fragment, replacement, detail):
    response = client.post("/api/configurations", json={"yaml": PROFILE.replace(fragment, replacement, 1)})
    assert response.status_code == 422, response.text
    assert detail in response.json()["detail"]
