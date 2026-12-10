import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fastapi import HTTPException

from backend.app import main
from backend.app import supabase_audit


@pytest.fixture
def audit_settings(monkeypatch):
    monkeypatch.setenv("ULTRAHACK_AUDIT_TOKEN", "service-reader")
    monkeypatch.setenv("ULTRAHACK_SUPABASE_URL", "https://my-test-project.supabase.co")
    monkeypatch.setenv("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    monkeypatch.setattr(main, "database", lambda: None)
    monkeypatch.setattr(main, "read_import_audit", lambda *_args: {"records": []})


@pytest.mark.parametrize(("upstream_status", "email", "confirmed", "anonymous", "expected"), [
    (200, "reader@example.com", True, False, 200),
    (200, "another@example.org", True, False, 200),
    (200, "reader@example.com", False, False, 403),
    (200, "reader@example.com", True, True, 403),
    (401, None, False, False, 401),
    (302, None, False, False, 503),
])
def test_audit_accepts_confirmed_supabase_users(
    monkeypatch, audit_settings, upstream_status, email, confirmed, anonymous, expected,
):
    called = []

    class AuthResponse:
        status = upstream_status

        def read(self, _limit):
            return json.dumps({
                "email": email,
                "email_confirmed_at": "2026-01-01" if confirmed else None,
                "is_anonymous": anonymous,
            }).encode()

    class AuthConnection:
        def __init__(self, host, timeout):
            assert host == "my-test-project.supabase.co" and timeout == 5

        def request(self, method, path, headers):
            called.append(headers["Authorization"])
            assert (method, path, headers["apikey"]) == ("GET", "/auth/v1/user", "sb_publishable_test")

        def getresponse(self):
            return AuthResponse()

        def close(self):
            pass

    monkeypatch.setattr(supabase_audit, "HTTPSConnection", AuthConnection)
    with TestClient(main.app) as client:
        route = f"/api/import-runs/{uuid4()}/records?outcome=empty_response"
        assert client.get(route).status_code == 401
        assert client.get(route, headers={"Authorization": "Bearer service-reader"}).status_code == 200
        assert client.get(route, headers={"Authorization": "Bearer supabase-jwt"}).status_code == expected
        assert client.post("/api/source-evidence", headers={"Authorization": "Bearer supabase-jwt"}, json={}).status_code != 200
    assert called == ["Bearer supabase-jwt"]


def test_audit_login_exposes_only_public_auth_settings(monkeypatch, audit_settings):
    with TestClient(main.app) as client:
        page = client.get("/audit-login").raise_for_status()
        assert "https://my-test-project.supabase.co" in page.text
        assert "sb_publishable_test" in page.text
        assert "Sign in with Google" in page.text
        assert "code_challenge_method" in page.text and "grant_type=pkce" in page.text
        assert "service-reader" not in page.text
        assert "__CSP_NONCE__" not in page.text
        assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
        assert page.headers["cache-control"] == "no-store"

        monkeypatch.setenv("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "sb_secret_do_not_expose")
        assert client.get("/audit-login").status_code == 503
        route = f"/api/import-runs/{uuid4()}/records?outcome=empty_response"
        assert client.get(route, headers={"Authorization": "Bearer service-reader"}).status_code == 200


def test_workspace_config_exposes_only_the_publishable_settings(monkeypatch, audit_settings):
    with TestClient(main.app) as client:
        response = client.get("/api/auth/config").raise_for_status()
        assert response.json() == {
            "url": "https://my-test-project.supabase.co",
            "publishableKey": "sb_publishable_test",
        }
        assert response.headers["cache-control"] == "no-store"

        monkeypatch.setenv("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "sb_secret_do_not_expose")
        unavailable = client.get("/api/auth/config")
        assert unavailable.status_code == 503
        assert unavailable.headers["cache-control"] == "no-store"


def test_workspace_can_read_replay_without_receiving_importer_decisions(monkeypatch, audit_settings):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "service-importer")
    monkeypatch.setattr(main, "read_incidents", lambda *_args: {"incidents": [], "decisions": ["import audit evidence"]})

    def authorize(_config, authorization):
        if authorization != "Bearer workspace-reader":
            raise HTTPException(401)

    monkeypatch.setattr(main, "authorize_supabase_audit", authorize)
    with TestClient(main.app) as client:
        route = f"/api/incidents?scenario_id=SYN-2027-S1&projection_id={uuid4()}"
        assert client.get(route).status_code == 401
        assert client.get(route, headers={"Authorization": "Bearer forged"}).status_code == 401
        workspace = client.get(route, headers={"Authorization": "Bearer workspace-reader"}).raise_for_status()
        assert workspace.json() == {"incidents": []}
        assert workspace.headers["cache-control"] == "no-store"
        importer = client.get(route, headers={"Authorization": "Bearer service-importer"}).raise_for_status()
        assert importer.json()["decisions"] == ["import audit evidence"]
        response = client.get("/api/source-evidence", headers={"Authorization": "Bearer workspace-reader"},
                              params={"scenario_id": "SYN-2027-S1", "projection_id": str(uuid4())})
        assert response.status_code == 401


def test_audit_config_reads_the_mounted_secret_on_each_request(monkeypatch, tmp_path):
    for name in ("ULTRAHACK_SUPABASE_URL", "ULTRAHACK_SUPABASE_PUBLISHABLE_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(supabase_audit, "_SETTINGS_DIR", tmp_path)
    assert supabase_audit.audit_auth_config() is None

    (tmp_path / "project_url").write_text("https://my-test-project.supabase.co")
    key = tmp_path / "publishable_key"
    key.write_text("sb_publishable_test")
    assert supabase_audit.audit_auth_config().publishable_key == "sb_publishable_test"

    key.write_text("sb_publishable_updated")
    assert supabase_audit.audit_auth_config().publishable_key == "sb_publishable_updated"
    with TestClient(main.app) as client:
        assert client.get("/api/auth/config").raise_for_status().json() == {
            "url": "https://my-test-project.supabase.co",
            "publishableKey": "sb_publishable_updated",
        }
