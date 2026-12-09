from __future__ import annotations

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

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


def _migrate(database_url: str) -> None:
    root = Path(__file__).resolve().parents[1]
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "migrations"))
    command.upgrade(config, "head")


@pytest.fixture
def client(tmp_path, monkeypatch):
    database_url = f"sqlite+pysqlite:///{tmp_path / 'claims.db'}"
    monkeypatch.delenv("DATABASE_URL", raising=False)
    _migrate(database_url)
    main.DATABASE_URL = database_url
    main._engine = None
    with TestClient(main.app) as test_client:
        yield test_client
    if main._engine is not None:
        main._engine.dispose()
        main._engine = None


def _claim(client: TestClient, scenario: str, *, value: str, observed: str, recorded: str | None = None):
    payload = {
        "scenario_id": scenario,
        "config_version": "demo-v1",
        "subject_ref": "shared-asset",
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
    claim = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z")
    assert claim["claim"]["resolution"] == "ambiguous"
    assert claim["fact_key"] is None


def test_retraction_and_explicit_rebuild_preserve_old_projection(client: TestClient):
    assert client.post("/api/configurations", json={"yaml": PROFILE}).status_code == 200
    assert client.post(
        "/api/reference-records",
        json={"config_version": "demo-v1", "records": [{"id": "shared-asset", "reference": "shared-asset"}]},
    ).status_code == 200
    claim = _claim(client, "one", value="ready", observed="2026-01-01T00:00:00Z")
    projection = claim["claim"]["projection_id"]
    assert client.post(f"/api/claims/{claim['claim']['id']}/retract", json={"reason": "invalid source"}).status_code == 200
    old = client.get("/api/facts/shared-asset.status", params={"scenario_id": "one", "projection_id": projection})
    assert old.json()["fact"] is None
    replacement_profile = PROFILE.replace("demo-v1", "demo-v2", 1)
    assert client.post("/api/configurations", json={"yaml": replacement_profile}).status_code == 200
    rebuilt = client.post("/api/rebuild", json={"config_version": "demo-v2", "source_config_version": "demo-v1"})
    assert rebuilt.status_code == 200
    assert rebuilt.json()["projection_id"] != projection
    assert client.get("/api/projections/" + rebuilt.json()["projection_id"]).json()["config_version"] == "demo-v2"


def test_configuration_rejects_missing_and_executable_policy(client: TestClient):
    missing = client.post("/api/configurations", json={"yaml": "version: bad\nthings: {}\nproperties: {}"})
    assert missing.status_code == 422
    executable = client.post("/api/configurations", json={"yaml": PROFILE + "\nrule: !!python/object/apply:os.system\n"})
    assert executable.status_code == 422
