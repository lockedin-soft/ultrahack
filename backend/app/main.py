from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError

EXPECTED_MIGRATION_REVISION = "0001_infrastructure_baseline"
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/ultrahack",
)
FRONTEND_DIR = Path(os.getenv("FRONTEND_DIR", "/app/web/dist"))

app = FastAPI(title="Ultrahack standalone backend", docs_url=None, redoc_url=None)


def _database_is_ready() -> bool:
    if not DATABASE_URL:
        return False

    try:
        engine = create_engine(DATABASE_URL, pool_pre_ping=True)
    except SQLAlchemyError:
        return False

    try:
        with engine.connect() as connection:
            revision = connection.execute(
                text("SELECT version_num FROM alembic_version")
            ).scalar_one_or_none()
        return revision == EXPECTED_MIGRATION_REVISION
    except (SQLAlchemyError, OSError):
        return False
    finally:
        engine.dispose()


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/readyz")
def readyz() -> JSONResponse:
    if not _database_is_ready():
        raise HTTPException(status_code=503, detail="database or migrations are not ready")
    return JSONResponse(
        status_code=200,
        content={"status": "ready", "migration_revision": EXPECTED_MIGRATION_REVISION},
    )


app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True, check_dir=False), name="frontend")
