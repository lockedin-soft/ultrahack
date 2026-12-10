"""Supabase sign-in for human readers of the import audit API."""

from __future__ import annotations

import json
import os
import re
from contextlib import closing
from dataclasses import dataclass
from http.client import HTTPException as HTTPClientError
from http.client import HTTPSConnection
from pathlib import Path

from fastapi import HTTPException

_SETTINGS_DIR = Path("/run/ultrahack-supabase")


@dataclass(frozen=True)
class SupabaseAuditConfig:
    host: str
    publishable_key: str
    allowed_emails: frozenset[str]

    @property
    def origin(self) -> str:
        return f"https://{self.host}"


def _setting(name: str, filename: str) -> str:
    if name in os.environ:
        return os.environ[name].strip()
    try:
        return (_SETTINGS_DIR / filename).read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def audit_auth_config() -> SupabaseAuditConfig | None:
    url = _setting("ULTRAHACK_SUPABASE_URL", "project_url").rstrip("/")
    key = _setting("ULTRAHACK_SUPABASE_PUBLISHABLE_KEY", "publishable_key")
    allowed = frozenset(
        address.strip().casefold()
        for address in _setting("ULTRAHACK_AUDIT_ALLOWED_EMAILS", "allowed_emails").split(",")
        if address.strip()
    )
    match = re.fullmatch(r"https://([a-z0-9-]+\.supabase\.co)", url)
    if not match or not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key) or not allowed:
        return None
    return SupabaseAuditConfig(match[1], key, allowed)


def authorize_supabase_audit(config: SupabaseAuditConfig, authorization: str) -> None:
    try:
        # Ask only the configured Auth project to validate the access token.
        # HTTPSConnection uses TLS verification and does not follow redirects.
        with closing(HTTPSConnection(config.host, timeout=5)) as connection:
            connection.request("GET", "/auth/v1/user", headers={
                "apikey": config.publishable_key,
                "Authorization": authorization,
                "Accept": "application/json",
            })
            response = connection.getresponse()
            if response.status in (400, 401, 403):
                raise HTTPException(401, "invalid audit access token", headers={"WWW-Authenticate": "Bearer"})
            if response.status != 200:
                raise HTTPException(503, "Supabase Auth is temporarily unavailable")
            user = json.loads(response.read(65536))
    except (OSError, HTTPClientError, ValueError) as error:
        raise HTTPException(503, "Supabase Auth is temporarily unavailable") from error

    if not isinstance(user, dict):
        raise HTTPException(503, "Supabase Auth returned an invalid response")
    email = user.get("email")
    if (
        not isinstance(email, str)
        or email.casefold() not in config.allowed_emails
        or not user.get("email_confirmed_at")
        or user.get("is_anonymous")
    ):
        raise HTTPException(403, "this account has no import audit access")
