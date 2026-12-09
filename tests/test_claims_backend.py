from __future__ import annotations

import os
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from backend.app import main


PROFILE = """\
version: demo-v1
things:
  asset:
    properties: [status]
properties:
  status:
    datatype: enum
    values: [ready, stopped]
policies:
  conflict_window_minutes: 15
  freshness_minutes: {status: 60}
  tolerances: {status: 0}
"""


def _migrate() -> None:
    root = Path(__file__).resolve().parents[1]
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "migrations"))
    command.upgrade(config, "head")


@pytest.fixture
def client(monkeypatch):
    database_url = make_url(os.environ.get("DATABASE_URL", main.DATABASE_URL))
    if database_url.get_backend_name() != "postgresql":
        pytest.fail("Set DATABASE_URL to a PostgreSQL database where tests can create schemas")
    schema = f"test_claims_{uuid4().hex}"
    admin = create_engine(database_url)
    with admin.begin() as conn:
        conn.execute(text(f"CREATE SCHEMA {schema}"))
    options = database_url.query.get("options", "")
    isolated_url = database_url.update_query_dict({"options": f"{options} -csearch_path={schema}".strip()})
    test_url = isolated_url.render_as_string(hide_password=False)
    monkeypatch.setenv("DATABASE_URL", test_url)
    monkeypatch.setattr(main, "DATABASE_URL", test_url)
    monkeypatch.setattr(main, "_engine", None)
    try:
        _migrate()
        with TestClient(main.app) as test_client:
            yield test_client
    finally:
        if main._engine is not None:
            main._engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()


def _claim(client: TestClient, scenario: str, *, value: str, observed: str, recorded: str | None = None, subject_ref: str = "shared-asset"):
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
    response = client.post("/api/claims", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def _read(client: TestClient, scenario: str = "one", **params):
    response = client.get("/api/facts/shared-asset.status", params={"scenario_id": scenario, **params})
    assert response.status_code == 200, response.text
    return response.json()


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
    assert late_query.json()["fact"]["value"] == "stopped"
    assert {e["id"] for e in late_query.json()["evidence"]} == {first["claim"]["id"], late["claim"]["id"]}
    assert [e["id"] for e in other.json()["evidence"]] == [second["claim"]["id"]]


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
    (PROFILE.replace("{status: 60}", "{status: -1}"), "policies.freshness_minutes.status"),
    (PROFILE.replace("{status: 0}", "{status: .inf}"), "policies.tolerances.status"),
])
def test_configuration_rejects_invalid_vocabulary_and_policies(client: TestClient, profile, detail):
    response = client.post("/api/configurations", json={"yaml": profile})
    assert response.status_code == 422, response.text
    assert detail in response.json()["detail"]
