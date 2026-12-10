from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

PROFILE = """\
version: demo-v1
things:
  asset:
    properties: [status]
properties:
  status:
    datatype: enum
    values: [ready, stopped]
  metric: {datatype: number}
policies:
  conflict_window_minutes: 15
  freshness_minutes: {status: 60, metric: 25}
  tolerances: {status: 0, metric: 0.2}
  authority:
    unmapped_rank: 0
    role_ranks: {observer: 5, reviewer: 10}
    source_roles: {source-a: observer, source-c: observer, source-d: reviewer}
"""


def _claim(client: TestClient, scenario: str, *, value, observed: str, recorded: str | None = None,
           subject_ref: str = "shared-asset", **fields):
    payload = {
        "scenario_id": scenario,
        "config_version": "demo-v1",
        "subject_ref": subject_ref,
        "property": "status",
        "value": value,
        "source_id": "source-a",
        "observed_at": observed,
    }
    if recorded:
        payload["recorded_at"] = recorded
    payload.update(fields)
    response = client.post("/api/claims", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def _read(client: TestClient, scenario: str = "one", *, prop: str = "status", **params):
    response = client.get(f"/api/facts/shared-asset.{prop}", params={"scenario_id": scenario, **params})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("restored", [False, True])
def test_trip_time_disagreement_uses_explicit_times_and_report_availability(client, restored):
    from backend.app.claims import submit_claim
    from backend.app.main import database
    from backend.backfill_trip_conflicts import backfill
    from sqlalchemy import text

    profile = PROFILE.replace("[status]", "[status, operating_status]").replace(
        "  metric: {datatype: number}",
        "  metric: {datatype: number}\n  operating_status: {datatype: enum, values: [in_service, out_of_service]}",
    ).replace("metric: 25}", "metric: 25, operating_status: 15}").replace(
        "metric: 0.2}", "metric: 0.2, operating_status: 0}",
    )
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    client.post("/api/reference-records", json={"config_version": "demo-v1", "records": [
        {"id": "shared-asset", "reference": "shared-asset", "type": "asset"},
    ]}).raise_for_status()

    def report(source, event, available, quote, **provenance):
        return submit_claim(database(), {
            "scenario_id": "one", "config_version": "demo-v1", "subject_ref": "shared-asset",
            "property": "operating_status", "value": "out_of_service", "source_id": source,
            "observed_at": f"2026-01-01T{event}:00Z", "recorded_at": "2026-01-01T18:00:00Z",
            "provenance": {"citation": {"quote": quote}, **provenance},
        }, source_available_at=datetime.fromisoformat(f"2026-01-01T{available}:00Z"))["claim"]["id"]

    early = report("control-room", "13:10", "13:10", "Circuit déclenché 14h10, WI échoué",
                   extraction_rule="confirmed-workbook-operating-state-v1")
    if restored:
        _claim(client, "one", property="operating_status", value="in_service", observed="2026-01-01T13:40:00Z",
               recorded="2026-01-01T18:00:00Z")
    late = report("field-team", "14:10", "14:15", "Circuit tripped at 15:10", time_text="15:10")
    report("field-team", "14:15", "14:15", "Circuit tripped at 15:10", time_basis="inferred_source")
    report("duty-manager", "14:10", "14:20", "Circuit tripped at 15:10", time_text="15:10")

    def read(at):
        return _read(client, prop="operating_status", valid_at=f"2026-01-01T{at}:00Z",
                     known_at="2026-01-01T18:00:00Z")

    assert not read("14:14")["conflicts"]
    current = read("14:20")
    assert current["fact"]["value"] == "out_of_service"
    if restored:
        assert not any(c.get("kind") == "trip_time" for c in current["conflicts"])
        return
    [conflict] = current["conflicts"]
    assert conflict["kind"] == "trip_time"
    assert conflict["observed_at"] == "2026-01-01T14:15:00Z"
    assert {side["id"]: side["observed_at"] for side in conflict["sides"]} == {
        early: "2026-01-01T13:10:00Z", late: "2026-01-01T14:10:00Z",
    }
    projection = current["projection_id"]
    with database().begin() as conn:
        conn.execute(text("DELETE FROM conflicts WHERE projection_id = :projection"), {"projection": projection})
    assert not read("14:20")["conflicts"]
    expected = {"shared-asset.operating_status": 2}
    assert backfill(database(), "one", projection) == expected
    assert not read("14:20")["conflicts"]
    assert backfill(database(), "one", projection, apply=True) == expected
    assert backfill(database(), "one", projection, apply=True) == {}
    assert read("14:20")["conflicts"] == [conflict]


def test_claims_are_bitemporal_and_scenario_scoped(client: TestClient):
    assert client.post("/api/configurations", json={"yaml": PROFILE}).status_code == 200
    assert client.post(
        "/api/reference-records",
        json={"config_version": "demo-v1", "records": [{"id": "shared-asset", "reference": "shared-asset", "type": "asset"}]},
    ).status_code == 200
    first = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z", recorded="2026-01-01T00:01:00Z")
    second = _claim(client, "two", value="stopped", observed="2026-01-01T00:00:00Z", recorded="2026-01-01T00:01:00Z")
    projection = first["claim"]["projection_id"]
    query = client.get(
        "/api/facts/shared-asset.status",
        params={"scenario_id": "one", "projection_id": projection, "valid_at": "2026-01-01T00:00:00Z", "known_at": "2026-01-01T00:02:00Z"},
    )
    assert query.json()["fact"]["value"] == "ready"
    other = client.get(
        "/api/facts/shared-asset.status",
        params={"scenario_id": "two", "projection_id": projection, "valid_at": "2026-01-01T00:00:00Z", "known_at": "2026-01-01T00:02:00Z"},
    )
    assert other.json()["fact"]["value"] == "stopped"
    late = _claim(client, "one", value="stopped", observed="2026-01-01T00:00:30Z")
    late_query = client.get(
        "/api/facts/shared-asset.status",
        params={"scenario_id": "one", "projection_id": projection, "valid_at": "2026-01-01T00:01:00Z"},
    )
    scope = {"scenario_id": "one", "projection_id": projection, "valid_at": "2026-01-01T00:01:00Z"}

    def listed(**overrides):
        return client.get("/api/facts", params={**scope, **overrides}).raise_for_status().json()["facts"]

    assert listed(known_at="2026-01-01T00:00:59Z") == []
    assert listed(known_at="2026-01-01T00:02:00Z", valid_at="2025-12-31T23:59:59Z") == []
    assert listed(known_at="2026-01-01T00:02:00Z") == [{"fact_key": "shared-asset.status", **query.json()["fact"]}]
    assert listed() == [{"fact_key": "shared-asset.status", **late_query.json()["fact"]}]
    assert listed(scenario_id="two") == [{"fact_key": "shared-asset.status", **other.json()["fact"]}]
    keyed = client.get("/api/facts", params={**scope, "fact_key": "shared-asset.status",
                                             "known_at": late_query.json()["knowledge_time"]})
    assert keyed.raise_for_status().json() == late_query.json()
    assert client.get("/api/facts", params={"scenario_id": "one"}).status_code == 422
    assert late_query.json()["fact"]["value"] == "stopped"
    assert {e["id"] for e in late_query.json()["evidence"]} == {first["claim"]["id"], late["claim"]["id"]}
    assert [e["id"] for e in other.json()["evidence"]] == [second["claim"]["id"]]
    client.post("/api/reference-records", json={"config_version": "demo-v1", "records": [
        {"id": "another-asset", "type": "asset"},
    ]}).raise_for_status()
    extra = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z", subject_ref="another-asset")
    assert [(f["fact_key"], f["claim_id"]) for f in listed()] == [
        ("another-asset.status", extra["claim"]["id"]), ("shared-asset.status", late["claim"]["id"]),
    ]


def test_unresolved_references_stay_evidence_only(client: TestClient):
    assert client.post("/api/configurations", json={"yaml": PROFILE}).status_code == 200
    ambiguous = client.post(
        "/api/reference-records",
        json={"config_version": "demo-v1", "records": [
            {"id": "asset-a", "reference": "same", "type": "asset"},
            {"id": "asset-b", "reference": "same", "type": "asset"},
        ]},
    )
    assert ambiguous.status_code == 200
    for ref, resolution in [("same", "ambiguous"), ("missing", "unmatched")]:
        claim = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z", subject_ref=ref)
        assert claim["fact_key"] is None
        evidence = client.get(f"/api/claims/{claim['claim']['id']}").json()
        assert (evidence["resolution"], evidence["source_id"]) == (resolution, "source-a")
    for key in ("asset-a.status", "asset-b.status"):
        assert client.get(f"/api/facts/{key}", params={"scenario_id": "one"}).json()["fact"] is None


def _load_profile(client: TestClient):
    response = client.post("/api/configurations", json={"yaml": PROFILE})
    assert response.status_code == 200, response.text
    assert client.post(
        "/api/reference-records",
        json={"config_version": "demo-v1", "records": [{"id": "shared-asset"}]},
    ).status_code == 200
    return response.json()["projection_id"]


def test_retraction_restores_surviving_value_at_each_cutoff(client: TestClient):
    projection = _load_profile(client)
    first = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z")["claim"]
    withdrawn = _claim(client, "one", value="stopped", observed="2026-01-02T00:00:00Z")["claim"]
    other = _claim(client, "two", value="stopped", observed="2026-01-02T00:00:00Z")["claim"]
    valid_at = "2026-01-03T00:00:00Z"
    historical = _read(client, projection_id=projection, valid_at=valid_at)
    assert historical["fact"]["claim_id"] == withdrawn["id"]
    retraction = client.post(f"/api/claims/{withdrawn['id']}/retract", json={"reason": "invalid source"})
    assert retraction.status_code == 200, retraction.text
    retracted_at = retraction.json()["claim"]["retracted_at"]
    before = (datetime.fromisoformat(retracted_at) - timedelta(microseconds=1)).isoformat()
    past = _read(client, projection_id=projection, valid_at=valid_at, known_at=before)
    assert past["fact"] == historical["fact"]
    assert past["evidence"] == historical["evidence"]
    current = _read(client, projection_id=projection, valid_at=valid_at, known_at=retracted_at)
    assert current["fact"]["claim_id"] == first["id"]
    assert {row["id"]: row["retracted_at"] for row in current["evidence"]} == {
        first["id"]: None, withdrawn["id"]: retracted_at,
    }
    other_fact = _read(client, "two", projection_id=projection)
    assert other_fact["fact"]["claim_id"] == other["id"]
    assert [row["id"] for row in other_fact["evidence"]] == [other["id"]]
    client.post(f"/api/claims/{first['id']}/retract").raise_for_status()
    assert _read(client, projection_id=projection)["fact"] is None
    listed = client.get("/api/facts", params={"scenario_id": "one", "projection_id": projection})
    assert listed.raise_for_status().json()["facts"] == []


@pytest.mark.parametrize("scope,expected_count", [({}, 2), ({"scenario_id": "one"}, 1)])
def test_explicit_rebuild_replays_compatible_evidence_in_scope(client: TestClient, scope, expected_count):
    old = _load_profile(client)
    surviving = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z")["claim"]
    incompatible = _claim(client, "one", value="stopped", observed="2026-01-02T00:00:00Z")["claim"]
    other = _claim(client, "two", value="ready", observed="2026-01-02T00:00:00Z")["claim"]
    original = _read(client, projection_id=old)
    replacement_profile = PROFILE.replace("demo-v1", "demo-v2", 1).replace("[ready, stopped]", "[ready]")
    response = client.post("/api/configurations", json={"yaml": replacement_profile})
    assert response.status_code == 200, response.text
    assert _read(client)["fact"] == original["fact"]
    assert _read(client, "two")["fact"]["claim_id"] == other["id"]
    rebuilt = client.post(
        "/api/rebuild", json={"config_version": "demo-v2", "source_config_version": "demo-v1", **scope},
    )
    assert rebuilt.status_code == 200, rebuilt.text
    assert rebuilt.json()["rebuilt_claims"] == expected_count
    projection = rebuilt.json()["projection_id"]
    assert projection not in {old, response.json()["projection_id"]}
    new = _read(client, projection_id=projection)
    assert new["fact"]["configuration_version"] == "demo-v2"
    assert new["fact"]["claim_id"] == surviving["id"]
    assert new["evidence"] == [surviving]
    old_read = _read(client, projection_id=old)
    assert old_read["fact"] == original["fact"]
    assert old_read["evidence"] == [surviving, incompatible]
    other_rebuilt = _read(client, "two", projection_id=projection)
    for selected, expected in ((old, incompatible), (projection, surviving)):
        listed = client.get("/api/facts", params={"scenario_id": "one", "projection_id": selected})
        assert [f["claim_id"] for f in listed.raise_for_status().json()["facts"]] == [expected["id"]]
    if scope:
        assert other_rebuilt["fact"] is None
        assert other_rebuilt["evidence"] == []
        assert _read(client, "two")["projection_id"] == old
    else:
        assert other_rebuilt["fact"]["claim_id"] == other["id"]
    client.post(f"/api/claims/{surviving['id']}/retract").raise_for_status()
    assert _read(client, projection_id=projection)["fact"] is None


@pytest.mark.parametrize(("profile", "detail"), [
    (PROFILE.replace("  conflict_window_minutes: 15\n", ""), "missing required settings"),
    (PROFILE + "  surprise: true\n", "unsupported policy settings"),
    (PROFILE + "rule: !!python/object/apply:os.system\n", "executable YAML"),
    (PROFILE.replace("conflict_window_minutes: 15", "conflict_window_minutes: bogus"), "policies.conflict_window_minutes"),
    (PROFILE + "  property_overrides: {status: {surprise: true}}\n", "policies.property_overrides.status.surprise"),
    (PROFILE + "roles: false\n", "roles must be a mapping"),
    (PROFILE.replace("status: 60", "status: -1"), "policies.freshness_minutes.status"),
    (PROFILE.replace("status: 0", "status: .inf"), "policies.tolerances.status"),
    (PROFILE.replace("status: 60, metric: 25", "status: 60"), "property 'metric' is missing required policy freshness_minutes"),
    (PROFILE.replace("status: 0, metric: 0.2", "status: 0"), "property 'metric' is missing required policy tolerance"),
    (PROFILE.split("  authority:")[0], "missing required settings: ['authority']"),
    (PROFILE.replace("source-d: reviewer", "source-d: unranked"), "requires a ranked role"),
])
def test_configuration_rejects_invalid_vocabulary_and_policies(client: TestClient, profile, detail):
    response = client.post("/api/configurations", json={"yaml": profile})
    assert response.status_code == 422, response.text
    assert detail in response.json()["detail"]


START = datetime.fromisoformat("2026-01-01T00:00:00+00:00")


def _at(minutes=0, **offset):
    return (START + timedelta(minutes=minutes, **offset)).isoformat()


def _submit(client, value, *, scenario="one", source="source-a", field=0, known=0, **fields):
    return _claim(
        client, scenario, value=value, source_id=source, observed=_at(field), recorded=_at(known), **fields,
    )["claim"]


@pytest.mark.parametrize("reverse", [False, True])
def test_authority_cannot_resolve_disagreement(client: TestClient, reverse):
    projection = _load_profile(client)
    reports = [
        ("ready", {"source": "source-a", "field": 1, "known": 2}),
        ("stopped", {"source": "source-b", "field": 0, "known": 3}),
    ]
    for scenario in ("one", "two"):
        evidence = {
            params["source"]: _submit(client, value, scenario=scenario, **params)["id"]
            for value, params in (reversed(reports) if reverse else reports)
        }
        [conflict] = _read(client, scenario, projection_id=projection, valid_at=_at(1), known_at=_at(3))["conflicts"]
        assert conflict["status"] == "open"
        assert conflict["known_at"] == "2026-01-01T00:03:00Z"
        assert conflict["preferred_claim_id"] == evidence["source-a"]
        assert {side["id"]: (side["value"], side["authority_rank"], side["provenance"]["source_id"])
                for side in conflict["sides"]} == {
            evidence["source-a"]: ("ready", 5, "source-a"), evidence["source-b"]: ("stopped", 0, "source-b"),
        }
        assert not _read(client, scenario, valid_at=_at(1), known_at=_at(2))["conflicts"]
        assert not _read(client, scenario, valid_at=_at(0), known_at=_at(3))["conflicts"]
        if scenario == "one":
            first_id = conflict["id"]
    for i, source in enumerate(("source-c", "source-d"), start=4):
        support = _submit(client, "ready", source=source, field=i, known=i)
        conflicts = {c["id"]: c for c in _read(client, projection_id=projection)["conflicts"]}
        assert conflicts[first_id]["status"] == "open"
        supporting_pair = next(c for c in conflicts.values() if support["id"] in {s["id"] for s in c["sides"]})
        assert supporting_pair["preferred_claim_id"] == support["id"]
    url = f"/api/facts/shared-asset.status/conflicts/{first_id}/resolve"
    payload = {"projection_id": projection, "operator_id": "operator-1", "reason": "Evidence reviewed", "valid_at": _at(10)}
    assert client.post(url, json={**payload, "scenario_id": "two"}).status_code == 404
    result = client.post(url, json={**payload, "scenario_id": "one"}).raise_for_status().json()
    assert client.post(url, json={**payload, "scenario_id": "one"}).status_code == 409
    resolution = result["resolution"]
    assert (resolution["operator_id"], resolution["reason"]) == ("operator-1", "Evidence reviewed")
    current = {c["id"]: c for c in _read(client, projection_id=projection, valid_at=_at(10),
                                        known_at=resolution["known_at"])["conflicts"]}
    assert current[first_id]["status"] == "resolved"
    assert current[first_id]["resolution"] == resolution
    assert any(c["status"] == "open" for c in current.values())
    for field, known in [(_at(9), resolution["known_at"]), (_at(10), _at(9))]:
        past = {c["id"]: c for c in _read(client, valid_at=field, known_at=known)["conflicts"]}
        assert past[first_id]["status"] == "open"
        assert past[first_id]["resolution"] is None
    assert [c["status"] for c in _read(client, "two", projection_id=projection)["conflicts"]] == ["open"]


def test_correction_keeps_original_and_independent_disagreement(client: TestClient):
    projection = _load_profile(client)
    independent = _submit(client, 20, source="source-b", property="metric")
    original = _submit(client, 10, field=1, known=1, property="metric")
    [original_conflict] = _read(client, prop="metric", projection_id=projection)["conflicts"]
    corrected = _submit(client, 12, field=2, known=4, property="metric", corrects_claim_id=original["id"])
    for field, known in [(1, 4), (2, 3)]:
        past = _read(client, prop="metric", projection_id=projection, valid_at=_at(field), known_at=_at(known))
        assert past["fact"]["claim_id"] == original["id"]
        assert past["conflicts"] == [original_conflict]
    current = _read(client, prop="metric", projection_id=projection, valid_at=_at(2), known_at=_at(4))
    assert current["fact"]["claim_id"] == corrected["id"]
    assert current["evidence"] == [independent, original, corrected]
    assert corrected["corrects_claim_id"] == original["id"]
    assert {frozenset(s["id"] for s in c["sides"] if s["active"]) for c in current["conflicts"]} == {
        frozenset([independent["id"]]), frozenset([independent["id"], corrected["id"]]),
    }
    assert {c["status"] for c in current["conflicts"]} == {"open"}
    change = _submit(client, 30, field=100, known=100, property="metric")
    later = _read(client, prop="metric", projection_id=projection, valid_at=_at(100))
    assert change["corrects_claim_id"] is None
    assert later["fact"]["claim_id"] == change["id"]
    assert later["conflicts"] == current["conflicts"]
    removed = client.post(f"/api/claims/{corrected['id']}/retract").raise_for_status().json()["claim"]
    after = _read(client, prop="metric", projection_id=projection, valid_at=_at(2), known_at=removed["retracted_at"])
    assert after["fact"]["claim_id"] == original["id"]
    assert {c["id"] for c in after["conflicts"]} == {c["id"] for c in current["conflicts"]}
    assert {c["status"] for c in after["conflicts"]} == {"open"}


@pytest.mark.parametrize("peer_first", [False, True])
@pytest.mark.parametrize(("field", "known", "original_opened"), [
    (1, 1, False),  # Correction precedes the candidate opening on both clocks.
    (2, 2, False),  # Correction is already visible at the exact opening cutoffs.
    (1, 3, True),   # Observation is backdated but knowledge arrives after opening.
    (3, 1, True),   # Knowledge is backdated but observation follows opening.
])
def test_backdated_correction_only_invalidates_pairs_that_never_opened(client, peer_first, field, known, original_opened):
    projection = _load_profile(client)
    original = _submit(client, "ready")

    def submit_peer():
        return _submit(client, "stopped", source="source-b", field=2, known=2)

    def submit_correction():
        return _submit(client, "stopped", field=field, known=known, corrects_claim_id=original["id"])

    if peer_first:
        peer = submit_peer()
        [provisional] = _read(client, valid_at=_at(2), known_at=_at(2))["conflicts"]
        correction = submit_correction()
    else:
        correction = submit_correction()
        peer = submit_peer()

    for cutoff in (2, 4):
        state = _read(client, projection_id=projection, valid_at=_at(cutoff), known_at=_at(cutoff))
        assert [{s["id"] for s in c["sides"]} for c in state["conflicts"]] == (
            [{original["id"], peer["id"]}] if original_opened else []
        )
        assert all(c["status"] == "open" for c in state["conflicts"])
    assert {row["id"] for row in state["evidence"]} == {original["id"], peer["id"], correction["id"]}
    if peer_first and not original_opened:
        url = f"/api/facts/shared-asset.status/conflicts/{provisional['id']}/resolve"
        response = client.post(url, json={
            "scenario_id": "one", "projection_id": projection, "operator_id": "op", "reason": "Stale view",
        })
        assert response.status_code == 404, response.text


@pytest.mark.parametrize("mutation", [
    {"scenario_id": "two"}, {"source_id": "source-b"}, {"subject_ref": "another"},
    {"property": "metric", "value": 10}, {"observed_at": _at(0)}, {"recorded_at": _at(0)},
])
def test_invalid_correction_cannot_supersede_evidence(client: TestClient, mutation):
    _load_profile(client)
    original = _submit(client, "ready", field=1, known=1)
    payload = {
        "scenario_id": "one", "config_version": "demo-v1", "subject_ref": "shared-asset",
        "property": "status", "value": "stopped", "source_id": "source-a",
        "observed_at": _at(2), "recorded_at": _at(2), "corrects_claim_id": original["id"],
    }
    response = client.post("/api/claims", json={**payload, **mutation})
    assert response.status_code == 422, response.text
    assert _read(client)["evidence"] == [original]


@pytest.mark.parametrize(("overrides", "boundary", "values", "expected"), [
    ("", 15, [11] * 3, [True, True, False]),
    ("conflict_window_minutes: 8", 8, [11] * 3, [True, True, False]),
    ("freshness_minutes: 4", 4, [11] * 3, [True, True, False]),
    ("", None, [10.299, 10.3, 10.301], [False, False, True]),
    ("tolerance: 0.05", None, [10.149, 10.15, 10.151], [False, False, True]),
])
def test_configured_conflict_boundaries(client: TestClient, overrides, boundary, values, expected):
    profile = PROFILE + f"  property_overrides: {{metric: {{{overrides}}}}}\n"
    projection = client.post("/api/configurations", json={"yaml": profile}).raise_for_status().json()["projection_id"]
    client.post("/api/reference-records", json={"config_version": "demo-v1", "records": [{"id": "shared-asset"}]}).raise_for_status()
    for offset, value, should_conflict in zip([-1, 0, 1], values, expected, strict=True):
        scenario = f"edge-{offset}"
        baseline = _submit(client, 10.1, scenario=scenario, property="metric")
        observed = _at(boundary, microseconds=offset) if boundary is not None else _at(0)
        comparison = _claim(client, scenario, value=value, observed=observed, recorded=_at(100),
                            source_id="source-b", property="metric")["claim"]
        conflicts = _read(client, scenario, prop="metric", projection_id=projection,
                          valid_at=observed, known_at=_at(100))["conflicts"]
        assert [{s["id"] for s in c["sides"]} for c in conflicts] == (
            [{baseline["id"], comparison["id"]}] if should_conflict else []
        )


def test_rebuild_uses_new_policy_without_relabeling_old_decisions(client: TestClient):
    old = _load_profile(client)
    a = _submit(client, 10, property="metric")
    b = _submit(client, 11, source="source-b", field=1, known=1, property="metric")
    _submit(client, 20, source="source-c", field=9, known=9, property="metric")
    before = _read(client, prop="metric", projection_id=old)
    assert len(before["conflicts"]) == 3
    url = f"/api/facts/shared-asset.metric/conflicts/{before['conflicts'][0]['id']}/resolve"
    client.post(url, json={"projection_id": old, "scenario_id": "one", "operator_id": "op",
                           "reason": "Checked original reports"}).raise_for_status()
    original = _read(client, prop="metric", projection_id=old)["conflicts"]
    updated = PROFILE.replace("demo-v1", "demo-v2") + """\
  property_overrides:
    metric:
      conflict_window_minutes: 2
      authority: {unmapped_rank: 10, role_ranks: {}, source_roles: {}}
"""
    client.post("/api/configurations", json={"yaml": updated}).raise_for_status()
    assert _read(client, prop="metric")["conflicts"] == original
    rebuilt = client.post("/api/rebuild", json={"config_version": "demo-v2", "source_config_version": "demo-v1"})
    rebuilt.raise_for_status()
    [conflict] = _read(client, prop="metric", projection_id=rebuilt.json()["projection_id"])["conflicts"]
    assert conflict["id"] != original[0]["id"]
    assert conflict["status"] == "open"
    assert conflict["preferred_claim_id"] == b["id"]
    assert {side["id"]: side["authority_rank"] for side in conflict["sides"]} == {a["id"]: 10, b["id"]: 10}
    assert _read(client, prop="metric", projection_id=old)["conflicts"] == original
