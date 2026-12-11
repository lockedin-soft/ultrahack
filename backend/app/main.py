from __future__ import annotations

import hmac
import os
from datetime import UTC, datetime
from functools import lru_cache
from html import escape
from pathlib import Path
from secrets import token_urlsafe
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Response
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from . import relevance_store
from .analysis_workspace import Question, investigate
from .claims import (
    add_reference_records,
    get_claim,
    load_configuration,
    parse_query_time,
    parse_time,
    read_fact,
    read_facts,
    rebuild,
    resolve_conflict,
    retract_claim,
    submit_claim,
)
from .import_audit import AuditOutcome, read_import_audit
from .import_evidence import (
    RecordID, SourceEvidence, SourceExtraction, browse_source_evidence, prepare_extraction, register_evidence,
    submit_extraction,
)
from .import_interpretation import CONTEXT_LIMIT
from .incident_read import read_incidents
from .incident_reports import render_sitrep, render_shift_handover
from .supabase_audit import audit_auth_config, authorize_supabase_audit
from .tasks import evaluate_projection_tasks, read_tasks

EXPECTED_MIGRATION_REVISION = "0011_item_relevance_outcomes"
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/ultrahack",
)
FRONTEND_DIR = Path(os.environ["FRONTEND_DIR"]) if "FRONTEND_DIR" in os.environ else (
    Path(__file__).resolve().parents[2] / "web" / "dist"
)

app = FastAPI(title="Ultrahack generic ontology backend", docs_url="/docs", redoc_url=None)
_engine: Engine | None = None


def database() -> Engine:
    global _engine
    if _engine is None:
        _engine = create_engine(DATABASE_URL, pool_pre_ping=True)
    return _engine


def _authorize_source_evidence(authorization: Annotated[str | None, Header()] = None) -> None:
    token = os.environ.get("ULTRAHACK_IMPORT_TOKEN")
    if not token:
        raise HTTPException(503, "source evidence API is disabled")
    if not hmac.compare_digest((authorization or "").encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "source evidence bearer token required", headers={"WWW-Authenticate": "Bearer"})


def _authorize_incident_read(authorization: Annotated[str | None, Header()] = None) -> bool:
    token = os.environ.get("ULTRAHACK_IMPORT_TOKEN")
    header = authorization or ""
    if token and hmac.compare_digest(header.encode(), f"Bearer {token}".encode()):
        return True
    config = audit_auth_config()
    if config:
        if not header.startswith("Bearer ") or not header[7:]:
            raise HTTPException(401, "workspace bearer token required", headers={"WWW-Authenticate": "Bearer"})
        authorize_supabase_audit(config, header)
        return False
    _authorize_source_evidence(authorization)
    return True


def _authorize_import_audit(authorization: Annotated[str | None, Header()] = None) -> None:
    token = os.environ.get("ULTRAHACK_AUDIT_TOKEN")
    header = authorization or ""
    if token and hmac.compare_digest(header.encode(), f"Bearer {token}".encode()):
        return
    config = audit_auth_config()
    if not token and not config:
        raise HTTPException(503, "import audit API is disabled")
    if config and header.startswith("Bearer ") and header[7:]:
        authorize_supabase_audit(config, header)
        return
    raise HTTPException(401, "audit bearer token required", headers={"WWW-Authenticate": "Bearer"})


@app.get("/api/auth/config")
def workspace_auth_config() -> JSONResponse:
    config = audit_auth_config()
    if config is None:
        raise HTTPException(
            503, "workspace sign-in is unavailable", headers={"Cache-Control": "no-store"}
        )
    return JSONResponse(
        {"url": config.origin, "publishableKey": config.publishable_key},
        headers={"Cache-Control": "no-store"},
    )


@app.get("/audit-login", response_class=HTMLResponse)
def audit_login() -> HTMLResponse:
    config = audit_auth_config()
    if config is None:
        raise HTTPException(503, "team audit login is disabled")
    nonce = token_urlsafe(24)
    html = Path(__file__).with_name("audit_login.html").read_text(encoding="utf-8")
    html = (html.replace("__SUPABASE_ORIGIN__", escape(config.origin, quote=True))
            .replace("__SUPABASE_KEY__", escape(config.publishable_key, quote=True))
            .replace("__CSP_NONCE__", nonce))
    return HTMLResponse(html, headers={
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": (
            f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; "
            f"connect-src 'self' {config.origin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        ),
    })


@app.get("/api/import-runs/{run_id}/records", dependencies=[Depends(_authorize_import_audit)])
def import_audit_records(
    run_id: UUID, outcome: AuditOutcome, response: Response,
    scenario_id: str | None = None, after: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return read_import_audit(database(), run_id, outcome, scenario_id, after, limit)


@app.post("/api/source-evidence", dependencies=[Depends(_authorize_source_evidence)])
def source_evidence_create(body: SourceEvidence) -> dict:
    return register_evidence(database(), body)


@app.get("/api/source-evidence/{record_id}/relevance", dependencies=[Depends(_authorize_source_evidence)])
def source_relevance_get(record_id: RecordID, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return relevance_store.read(database(), record_id)


@app.get("/api/source-evidence/{record_id}/relevance/{input_revision}",
         dependencies=[Depends(_authorize_source_evidence)])
def source_relevance_status(record_id: RecordID, input_revision: RecordID, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return relevance_store.read_status(database(), record_id, input_revision)


@app.post("/api/source-evidence/{record_id}/relevance", dependencies=[Depends(_authorize_source_evidence)])
def source_relevance_assess(record_id: RecordID, input_revision: RecordID) -> dict:
    return relevance_store.assess(database(), record_id, input_revision)


@app.get("/api/source-evidence/{record_id}/extraction", dependencies=[Depends(_authorize_source_evidence)])
def source_extraction_prepare(
    record_id: str, run_id: UUID, context_ids: Annotated[list[str] | None, Query(max_length=CONTEXT_LIMIT)] = None,
) -> dict:
    return prepare_extraction(database(), run_id, record_id, context_ids or [])


def _database_is_ready() -> bool:
    if not DATABASE_URL:
        return False
    try:
        with database().connect() as connection:
            revision = connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one_or_none()
        return revision == EXPECTED_MIGRATION_REVISION
    except (SQLAlchemyError, OSError):
        return False


def _clock(value: str | None, field: str, fallback: datetime) -> datetime:
    return parse_query_time(value, field, fallback)


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/readyz")
def readyz() -> JSONResponse:
    if not _database_is_ready():
        raise HTTPException(status_code=503, detail="database or migrations are not ready")
    return JSONResponse(status_code=200, content={"status": "ready", "migration_revision": EXPECTED_MIGRATION_REVISION})


@app.post("/api/configurations")
def configuration_create(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    yaml_text = body.get("yaml", body.get("yaml_text"))
    return load_configuration(database(), yaml_text, body.get("config_version"))


@app.get("/api/configurations/{version}")
def configuration_get(version: str) -> dict[str, Any]:
    from .claims import _config

    return _config(database(), version)


@app.get("/api/ontology")
def ontology(version: str | None = None) -> dict[str, Any]:
    from .claims import _config

    if version is None:
        with database().connect() as conn:
            row = conn.execute(text("SELECT version FROM ontology_configurations ORDER BY created_at DESC LIMIT 1")).first()
        if row is None:
            raise HTTPException(404, "no ontology configuration has been loaded")
        version = row[0]
    return _config(database(), version)


@app.post("/api/reference-records")
@app.post("/api/reference-data")
@app.post("/api/references")
def reference_records(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    return add_reference_records(database(), body)


@app.post("/api/claims")
@app.post("/api/normalized-claims")
def claim_create(
    body: dict[str, Any] | list[dict[str, Any]] = Body(...),
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    if isinstance(body, dict) and "source_extraction" in body:
        _authorize_source_evidence(authorization)
        if body.keys() != {"source_extraction"}:
            raise HTTPException(422, "submit source extraction on its own")
        try:
            extraction = SourceExtraction.model_validate(body["source_extraction"])
        except ValidationError as exc:
            raise HTTPException(422, "invalid source extraction") from exc
        return submit_extraction(database(), extraction)
    if isinstance(body, list):
        return {"claims": [submit_claim(database(), item) for item in body]}
    if "claims" in body:
        claims = body["claims"]
        if not isinstance(claims, list):
            raise HTTPException(422, "claims must be a list")
        return {"claims": [submit_claim(database(), item) for item in claims]}
    return submit_claim(database(), body)


@app.get("/api/claims/{claim_id}")
def claim_get(claim_id: str) -> dict[str, Any]:
    return get_claim(database(), claim_id)


@app.post("/api/claims/{claim_id}/retract")
def claim_retract(claim_id: str, body: dict[str, Any] | None = Body(default=None)) -> dict[str, Any]:
    return retract_claim(database(), claim_id, (body or {}).get("reason"))


def _read_times(valid_at: str | None, known_at: str | None) -> tuple[datetime, datetime]:
    now = datetime.now(UTC)
    if known_at and not valid_at:
        valid = known = parse_time(known_at, "known_at")
    else:
        valid = _clock(valid_at, "valid_at", now)
        known = _clock(known_at, "known_at", now)
    return valid, known


@app.get("/api/source-evidence", dependencies=[Depends(_authorize_source_evidence)])
def source_evidence_query(
    scenario_id: str,
    projection_id: str,
    valid_at: str | None = None,
    known_at: str | None = None,
    after: Annotated[RecordID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> dict[str, Any]:
    valid, known = _read_times(valid_at, known_at)
    return browse_source_evidence(database(), scenario_id, projection_id, valid, known, after, limit)


@app.get("/api/facts")
def fact_query(
    scenario_id: str,
    fact_key: str | None = None,
    valid_at: str | None = None,
    known_at: str | None = None,
    projection_id: str | None = None,
    include_press: bool = False,
) -> dict[str, Any]:
    valid, known = _read_times(valid_at, known_at)
    if fact_key is None:
        if not projection_id:
            raise HTTPException(422, "projection_id is required to list facts")
        return read_facts(database(), scenario_id, valid, known, projection_id, include_press=include_press)
    return read_fact(database(), fact_key, scenario_id, valid, known, projection_id)


@app.get("/api/facts/{fact_key}")
def fact_get(
    fact_key: str,
    scenario_id: str,
    valid_at: str | None = None,
    known_at: str | None = None,
    projection_id: str | None = None,
) -> dict[str, Any]:
    valid, known = _read_times(valid_at, known_at)
    return read_fact(database(), fact_key, scenario_id, valid, known, projection_id)


@app.post("/api/facts/{fact_key}/conflicts/{conflict_id}/resolve")
def conflict_resolve(fact_key: str, conflict_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    return resolve_conflict(database(), fact_key, conflict_id, body)


@app.get("/api/incidents", response_model=dict[str, Any], responses={200: {"content": {"application/pdf": {
    "schema": {"type": "string", "format": "binary"},
}}}})
def incident_query(
    scenario_id: str,
    projection_id: str,
    importer: Annotated[bool, Depends(_authorize_incident_read)],
    response: Response,
    valid_at: str | None = None,
    known_at: str | None = None,
    accept: Annotated[str | None, Header()] = None,
    report_type: Literal["sitrep", "shift-handover", "c-trap"] = "sitrep",
) -> dict[str, Any] | Response:
    valid, known = _read_times(valid_at, known_at)
    pdf = accept == "application/pdf"
    if pdf:
        if scenario_id != "SYN-2027-S1":
            raise HTTPException(422, "Incident reports are available for the S1 replay")
        # Older clients may still request the SITREP using the legacy report type.
        sitrep = report_type != "shift-handover"
        render, filename = (render_sitrep, "SITREP.pdf") if sitrep else (
            render_shift_handover, "shift-handover-report.pdf")
        result = read_incidents(database(), scenario_id, projection_id, valid, known,
                                include_cci_lead=sitrep, include_report_sources=True)
        return Response(render(result, valid, known), media_type="application/pdf", headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Vary": "Accept",
        })
    result = read_incidents(database(), scenario_id, projection_id, valid, known)
    if not importer:
        result.pop("decisions", None)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Vary"] = "Accept"
    return result


@app.get("/api/tasks")
def task_query(
    scenario_id: str,
    projection_id: str,
    valid_at: str | None = None,
    known_at: str | None = None,
    due_by: str | None = None,
) -> dict[str, Any]:
    valid, known = _read_times(valid_at, known_at)
    deadline_cutoff = parse_time(due_by, "due_by") if due_by is not None else None
    return read_tasks(database(), projection_id, scenario_id, valid, known, deadline_cutoff)


@app.post("/api/tasks/evaluate")
def task_evaluate(
    scenario_id: str,
    projection_id: str,
    valid_at: str | None = None,
    known_at: str | None = None,
) -> dict[str, Any]:
    valid, known = _read_times(valid_at, known_at)
    return evaluate_projection_tasks(database(), projection_id, scenario_id, valid, known)


@app.post("/api/rebuild")
def projection_rebuild(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    return rebuild(database(), body)


@app.get("/api/projections/{projection_id}")
def projection_get(projection_id: str) -> dict[str, Any]:
    with database().connect() as conn:
        row = conn.execute(
            text("SELECT id, config_version, reason, created_at FROM projections WHERE id = :id"), {"id": projection_id}
        ).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "projection not found")
    return {"id": row["id"], "config_version": row["config_version"], "reason": row["reason"], "created_at": row["created_at"].isoformat()}


@lru_cache(maxsize=1)
def _analysis_database(url: str) -> Engine:
    return create_engine(url, pool_pre_ping=True)


@app.post("/api/analysis", dependencies=[Depends(_authorize_incident_read)])
def analyze_replay(body: Question, response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    url = os.getenv("ULTRAHACK_AGENT_DATABASE_URL")
    return investigate(_analysis_database(url) if url else database(), body)


app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True, check_dir=False), name="frontend")
