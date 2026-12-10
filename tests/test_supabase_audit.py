import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app import main
from backend.app import supabase_audit


@pytest.fixture
def audit_settings(monkeypatch):
    monkeypatch.setenv("ULTRAHACK_AUDIT_TOKEN", "service-reader")
    monkeypatch.setenv("ULTRAHACK_SUPABASE_URL", "https://my-test-project.supabase.co")
    monkeypatch.setenv("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    monkeypatch.setenv("ULTRAHACK_AUDIT_ALLOWED_EMAILS", " Reader@example.com, AUDITOR@example.com ")
    monkeypatch.setattr(main, "database", lambda: None)
    monkeypatch.setattr(main, "read_import_audit", lambda *_args: {"records": []})


@pytest.mark.parametrize(("upstream_status", "email", "confirmed", "expected"), [
    (200, "reader@example.com", True, 200),
    (200, "unknown@example.com", True, 403),
    (200, "reader@example.com", False, 403),
    (401, None, False, 401),
    (302, None, False, 503),
])
def test_audit_only_accepts_allowed_supabase_users(
    monkeypatch, audit_settings, upstream_status, email, confirmed, expected,
):
    called = []

    class AuthResponse:
        status = upstream_status

        def read(self, _limit):
            return json.dumps({"email": email, "email_confirmed_at": "2026-01-01" if confirmed else None}).encode()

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
        assert "service-reader" not in page.text and "Reader@example.com" not in page.text
        assert "__CSP_NONCE__" not in page.text
        assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
        assert page.headers["cache-control"] == "no-store"

        monkeypatch.setenv("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "sb_secret_do_not_expose")
        assert client.get("/audit-login").status_code == 503
        route = f"/api/import-runs/{uuid4()}/records?outcome=empty_response"
        assert client.get(route, headers={"Authorization": "Bearer service-reader"}).status_code == 200


def test_audit_config_reads_the_mounted_secret_on_each_request(monkeypatch, tmp_path):
    for name in ("ULTRAHACK_SUPABASE_URL", "ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "ULTRAHACK_AUDIT_ALLOWED_EMAILS"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(supabase_audit, "_SETTINGS_DIR", tmp_path)
    assert supabase_audit.audit_auth_config() is None

    (tmp_path / "project_url").write_text("https://my-test-project.supabase.co")
    (tmp_path / "publishable_key").write_text("sb_publishable_test")
    allowlist = tmp_path / "allowed_emails"
    allowlist.write_text("reader@example.com")
    assert supabase_audit.audit_auth_config().allowed_emails == {"reader@example.com"}

    allowlist.write_text("another@example.com")
    assert supabase_audit.audit_auth_config().allowed_emails == {"another@example.com"}
