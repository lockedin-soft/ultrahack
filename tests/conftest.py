import os
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from backend.app import main


def _migrate() -> None:
    root = Path(__file__).resolve().parents[1]
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "migrations"))
    command.upgrade(config, "head")


@contextmanager
def _isolated_client(monkeypatch):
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
    try:
        with monkeypatch.context() as scoped:
            scoped.setenv("DATABASE_URL", test_url)
            scoped.setattr(main, "DATABASE_URL", test_url)
            scoped.setattr(main, "_engine", None)
            try:
                _migrate()
                with TestClient(main.app) as test_client:
                    yield test_client
            finally:
                if main._engine is not None:
                    main._engine.dispose()
    finally:
        try:
            with admin.begin() as conn:
                conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        finally:
            admin.dispose()


@pytest.fixture
def fresh_client(monkeypatch):
    def create():
        return _isolated_client(monkeypatch)

    return create


@pytest.fixture
def client(fresh_client):
    with fresh_client() as test_client:
        yield test_client
