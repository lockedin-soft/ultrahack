"""Protected batch import of the registered conversational corpus."""

from __future__ import annotations

import hmac
import json
import logging
import math
import os
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from hashlib import sha256
from itertools import islice
from pathlib import Path
from threading import Thread
from typing import Annotated, Callable
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from .claims import _config, dumps, iso, submit_claim, utc_now
from .import_interpretation import VERSION, References, available, interpret, messages
from .import_model import CompletionError, OpenRouter, OversizedPrompt
from .import_sources import Record, parse_source

DATASET = "elia-exercise"
SCENARIOS = {
    "SYN-2027-S1": "SYN-2027-S1_Winter_storm_icing",
    "SYN-2027-S2": "SYN-2027-S2_Substation_fire_380kV",
    "SYN-2027-S3": "SYN-2027-S3_Cyber_and_sabotage",
}
CHANNELS = {"teams": ".json", "whatsapp": ".txt", "jabber": ".txt", "email": ".eml",
            "calls": ".txt", "transcripts": ".txt"}
BUDGET = Decimal(1)
LOG = logging.getLogger(__name__)
RUN_LOCK = "(hashtext(current_schema()), 38431901)"
ADMISSION_LOCK = "(hashtext(current_schema()), 38431902)"


class StartImport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dataset_id: str
    scenario_ids: list[str] = Field(min_length=1, max_length=3)
    config_version: str = Field(min_length=1, max_length=200)


def _authorize(authorization: Annotated[str | None, Header()] = None) -> None:
    token = os.environ.get("ULTRAHACK_IMPORT_TOKEN")
    if not token:
        raise HTTPException(503, "imports are disabled")
    if not hmac.compare_digest((authorization or "").encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "import bearer token required", headers={"WWW-Authenticate": "Bearer"})


def _root() -> Path:
    return Path(os.environ.get("ULTRAHACK_DATASET_ROOT") or
                Path(__file__).resolve().parents[2] / "data" / "1_dataset_for_teams")


def _interrupt(conn: Connection) -> None:
    conn.execute(text("""
        UPDATE import_extractions SET status = 'interrupted', error = 'worker exited during extraction'
        WHERE status = 'running' AND run_id IN (SELECT id FROM import_runs WHERE status = 'running')
    """))
    conn.execute(text("""
        UPDATE import_run_sources SET status = 'interrupted' WHERE status IN ('pending', 'parsed')
          AND run_id IN (SELECT id FROM import_runs WHERE status = 'running')
    """))
    conn.execute(text("""
        UPDATE import_runs SET status = 'interrupted', finished_at = now(), error = 'import worker is no longer active',
          unconfirmed_usd = unconfirmed_usd + reserved_usd, reserved_usd = 0 WHERE status = 'running'
    """))


def imports_router(database: Callable[[], Engine]) -> APIRouter:
    router = APIRouter(prefix="/api/imports", dependencies=[Depends(_authorize)])

    @router.post("", status_code=202)
    def start(body: StartImport) -> dict:
        scenario_ids = sorted(set(body.scenario_ids))
        if body.dataset_id != DATASET or any(s not in SCENARIOS for s in scenario_ids):
            raise HTTPException(422, "unknown registered dataset or scenario")
        engine = database()
        worker = engine.connect()
        handed_off = False
        try:
            # Keep the session lock through the worker's entire lifetime. Detach it
            # from the pool so returning or abandoning the connection releases it.
            worker.detach()
            with worker.begin():
                worker.execute(text(f"SELECT pg_advisory_xact_lock{ADMISSION_LOCK}"))
                if not worker.execute(text(f"SELECT pg_try_advisory_lock{RUN_LOCK}")).scalar_one():
                    active = worker.execute(text("""
                        SELECT id, dataset_id, scenario_ids, config_version FROM import_runs WHERE status = 'running'
                    """)).mappings().one_or_none()
                    if (active and active["dataset_id"] == body.dataset_id and active["scenario_ids"] == scenario_ids
                            and active["config_version"] == body.config_version):
                        return {"id": active["id"]}
                    raise HTTPException(409, "another import is active")
                _interrupt(worker)
                config = _config(engine, body.config_version)
                if config.get("task_rules"):
                    raise HTTPException(422, "imports require an ontology version without generated task rules")
                try:
                    model = OpenRouter.from_env()
                except ValueError as exc:
                    raise HTTPException(503, str(exc)) from exc
                run_id = str(uuid4())
                extractor = f"{VERSION}/{model.version}"
                worker.execute(text("""
                    INSERT INTO import_runs (id, dataset_id, scenario_ids, config_version, extractor_version, status, started_at)
                    VALUES (:id, :dataset, CAST(:scenarios AS jsonb), :version, :extractor, 'running', now())
                """), {"id": run_id, "dataset": body.dataset_id, "scenarios": dumps(scenario_ids),
                         "version": body.config_version, "extractor": extractor})
            Thread(target=_run, args=(engine, worker, run_id, scenario_ids, config, model, extractor, _root()),
                   name=f"import-{run_id}", daemon=True).start()
            handed_off = True
            return {"id": run_id}
        finally:
            if not handed_off:
                worker.close()

    @router.get("/{run_id}")
    def status(run_id: str) -> dict:
        with database().begin() as conn:
            run = _get_run(conn, run_id)
            if run["status"] == "running":
                conn.execute(text(f"SELECT pg_advisory_xact_lock{ADMISSION_LOCK}"))
            if run["status"] == "running" and conn.execute(
                text(f"SELECT pg_try_advisory_xact_lock{RUN_LOCK}")
            ).scalar_one():
                _interrupt(conn)
                run = _get_run(conn, run_id)
            sources = conn.execute(text("""
                SELECT path, scenario_id, channel, sha256, status, record_count, processed_count, unavailable, errors
                FROM import_run_sources WHERE run_id = :id ORDER BY path
            """), {"id": run_id}).mappings().all()
        progress: dict[str, int] = defaultdict(int)
        for source in sources:
            progress[source["status"]] += 1
        return {**run, "spent_usd": str(run["spent_usd"]), "reserved_usd": str(run["reserved_usd"]),
                "unconfirmed_usd": str(run["unconfirmed_usd"]), "budget_usd": str(BUDGET),
                "source_count": len(sources), "progress": progress, "sources": [dict(s) for s in sources]}

    return router


def _get_run(conn: Connection, run_id: str) -> dict:
    row = conn.execute(text("SELECT * FROM import_runs WHERE id = :id"), {"id": run_id}).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "import run not found")
    return dict(row)


def _digest(*parts: str) -> str:
    return sha256(dumps(parts).encode()).hexdigest()


@dataclass(frozen=True)
class InputRecord:
    id: str
    path: str
    scenario: str
    channel: str
    record: Record

    @property
    def body(self) -> str:
        return self.record.body

    @property
    def metadata(self) -> dict:
        return self.record.metadata

    @property
    def locator(self) -> str:
        return self.record.locator

    @property
    def source_time(self) -> datetime | None:
        return self.record.source_time


def _projection(conn: Connection, run_id: str, version: str, extractor: str) -> str:
    params = {"version": version, "extractor": extractor}
    projection = conn.execute(text("""
        SELECT projection_id FROM import_projections WHERE config_version = :version AND extractor_version = :extractor
    """), params).scalar_one_or_none()
    if projection is None:
        projection = str(uuid4())
        params["projection"] = projection
        conn.execute(text("""
            INSERT INTO projections (id, config_version, reason, created_at)
            VALUES (:projection, :version, 'conversational import', now())
        """), params)
        conn.execute(text("""
            INSERT INTO import_projections (config_version, extractor_version, projection_id)
            VALUES (:version, :extractor, :projection)
        """), params)
    conn.execute(text("UPDATE import_runs SET projection_id = :p WHERE id = :id"), {"p": projection, "id": run_id})
    return projection


def _source_error(conn: Connection, run_id: str, path: str, error: dict) -> None:
    conn.execute(text("""
        UPDATE import_run_sources SET errors = errors || CAST(:error AS jsonb) WHERE run_id = :run AND path = :path
    """), {"run": run_id, "path": path, "error": dumps([error])})


def _inventory(conn: Connection, run_id: str, scenario_ids: list[str], root: Path) -> list[InputRecord]:
    inventory = []
    for scenario in scenario_ids:
        for channel, extension in CHANNELS.items():
            if channel == "jabber" and scenario != "SYN-2027-S3":
                continue
            directory = root / SCENARIOS[scenario] / channel
            paths = sorted(p for p in directory.glob(f"*{extension}") if p.is_file())
            for path in paths or [directory]:
                inventory.append((path, path.relative_to(root).as_posix(), scenario, channel, bool(paths)))
    with conn.begin():
        conn.execute(text("""
            INSERT INTO import_run_sources (run_id, path, scenario_id, channel, status)
            VALUES (:run, :path, :scenario, :channel, 'pending')
        """), [{"run": run_id, "path": rel, "scenario": s, "channel": ch} for _, rel, s, ch, _ in inventory])
    result = []
    for path, rel, scenario, channel, exists in inventory:
        digest = None
        try:
            if not exists:
                raise ValueError("registered source directory contains no files of the expected format")
            raw = path.read_bytes()
            digest = sha256(raw).hexdigest()
            parsed = parse_source(path, channel, raw)
            if not parsed:
                raise ValueError("source did not contain any readable records")
            for record in parsed:
                strings = (record.body, record.conversation, record.locator, record.source_time_text or "")
                for value in strings:
                    value.encode("utf-8")
                    if "\0" in value:
                        raise ValueError("source text contains a NUL character")
                json.dumps(record.metadata, ensure_ascii=False).encode("utf-8")
                if "\\u0000" in dumps(record.metadata):
                    raise ValueError("source metadata contains a NUL character")
        except (ValueError, OSError) as exc:
            with conn.begin():
                conn.execute(text("""
                    UPDATE import_run_sources SET sha256 = :sha, status = 'failed' WHERE run_id = :run AND path = :path
                """), {"sha": digest, "run": run_id, "path": rel})
                reason = ("source could not be read" if isinstance(exc, OSError) else
                          "source is not valid UTF-8" if isinstance(exc, UnicodeError) else str(exc))
                _source_error(conn, run_id, rel, {"stage": "parse", "reason": reason})
            continue
        records = [InputRecord(_digest(DATASET, scenario, rel, digest, r.locator), rel, scenario, channel, r) for r in parsed]
        # A partial parse retains its evidence, but cannot supply model context.
        with conn.begin():
            conn.execute(text("""
                INSERT INTO import_records (id, first_run_id, dataset_id, scenario_id, path, sha256, channel, locator,
                                            conversation, body, source_time, source_time_text, metadata, imported_at)
                VALUES (:id, :run, :dataset, :scenario, :path, :sha, :channel, :locator, :conversation, :body,
                        :clock, :clock_text, CAST(:metadata AS jsonb), now()) ON CONFLICT (id) DO NOTHING
            """), [{"id": r.id, "run": run_id, "dataset": DATASET, "scenario": scenario, "path": rel, "sha": digest,
                     "channel": channel, "locator": r.locator, "conversation": r.record.conversation, "body": r.body,
                     "clock": r.source_time, "clock_text": r.record.source_time_text, "metadata": dumps(r.metadata)}
                    for r in records])
            unavailable = [{"locator": r.locator, "payload": item} for r in records
                           for item in r.metadata.get("unavailable", [])]
            conn.execute(text("""
                UPDATE import_run_sources SET status = 'parsed', sha256 = :sha, record_count = :count,
                  unavailable = CAST(:unavailable AS jsonb) WHERE run_id = :run AND path = :path
            """), {"sha": digest, "count": len(records), "unavailable": dumps(unavailable), "run": run_id, "path": rel})
            for record in records:
                if reason := record.metadata.get("parse_error"):
                    _source_error(conn, run_id, rel, {"stage": "parse", "locator": record.locator, "reason": reason})
        result.extend(records)
    return result


def _processed(conn: Connection, run_id: str, record: InputRecord, error: str | None = None) -> None:
    if error:
        _source_error(conn, run_id, record.path, {"stage": "extract", "locator": record.locator, "reason": error})
    conn.execute(text("""
        UPDATE import_run_sources SET processed_count = processed_count + 1 WHERE run_id = :run AND path = :path
    """), {"run": run_id, "path": record.path})


def _reject_constant(_value: str):
    raise ValueError("non-finite JSON number")


def _parse_number(value: str) -> float:
    number = float(value)
    if not math.isfinite(number):
        _reject_constant(value)
    return number


def _parse_object(items: list[tuple]) -> dict:
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("duplicate JSON object key")
    return result


def _extract(engine: Engine, conn: Connection, run_id: str, record: InputRecord, context: list[InputRecord],
             config: dict, references: References, projection: str, extractor: str, model: OpenRouter) -> str | None:
    if record.metadata.get("parse_error") or record.metadata.get("record_kind") == "system":
        with conn.begin():
            _processed(conn, run_id, record)
        return None
    request = messages(record, context, config, references)
    key = _digest(projection, extractor, request[1]["content"], dumps(references.author(record)))
    with conn.begin():
        prior = conn.execute(text("""
            SELECT status FROM import_extractions WHERE interpretation_key = :key
            AND status IN ('accepted', 'rejected_candidates')
        """), {"key": key}).scalar_one_or_none()
        if prior:
            _processed(conn, run_id, record, "reused extraction has rejected candidates" if prior == "rejected_candidates" else None)
            return None
    try:
        bound = model.estimate(request)
        if not bound.is_finite() or bound < 0:
            raise ValueError("OpenRouter charge cannot be bounded")
    except OversizedPrompt as exc:
        with conn.begin():
            _processed(conn, run_id, record, str(exc))
        return None
    except ValueError as exc:
        with conn.begin():
            _source_error(conn, run_id, record.path, {"stage": "budget", "locator": record.locator, "reason": str(exc)})
        return "unbounded_route"
    attempt = str(uuid4())
    with conn.begin():
        fit = conn.execute(text("""
            UPDATE import_runs SET reserved_usd = :bound WHERE id = :id
            AND spent_usd + unconfirmed_usd + reserved_usd + :bound <= 1 RETURNING id
        """), {"id": run_id, "bound": bound}).scalar_one_or_none()
        if fit is None:
            _source_error(conn, run_id, record.path, {"stage": "budget", "locator": record.locator,
                                                     "reason": "next call maximum exceeds remaining budget"})
            return "budget_stop"
        conn.execute(text("""
            INSERT INTO import_extractions (id, run_id, record_id, interpretation_key, status, context_ids,
                                            max_charge_usd, imported_at)
            VALUES (:id, :run, :record, :key, 'running', CAST(:context AS jsonb), :bound, now())
        """), {"id": attempt, "run": run_id, "record": record.id, "key": key, "bound": bound,
                 "context": dumps([r.id for r in context])})

    response_error = None
    try:
        response, cost = model.complete(request)
    except CompletionError as exc:
        cost, response_error = exc.cost, str(exc)
    except ValueError as exc:
        with conn.begin():
            conn.execute(text("""
                UPDATE import_runs SET unconfirmed_usd = unconfirmed_usd + reserved_usd, reserved_usd = 0 WHERE id = :id
            """), {"id": run_id})
            _failure(conn, attempt, run_id, record, str(exc))
        return None

    with conn.begin():
        conn.execute(text("""
            UPDATE import_runs SET spent_usd = spent_usd + :cost, reserved_usd = 0 WHERE id = :id
        """), {"id": run_id, "cost": cost})
        conn.execute(text("UPDATE import_extractions SET charged_usd = :cost WHERE id = :id"),
                     {"id": attempt, "cost": cost})
        if cost > bound or response_error:
            _failure(conn, attempt, run_id, record, response_error or "reported provider charge exceeded the preflight bound")
            return "charge_outside_bound" if cost > bound else None
    try:
        candidates = json.loads(response, parse_constant=_reject_constant, parse_float=_parse_number,
                                object_pairs_hook=_parse_object)
        if not isinstance(candidates, list):
            raise ValueError("extraction must return a JSON array")
    except (ValueError, RecursionError) as exc:
        with conn.begin():
            _failure(conn, attempt, run_id, record, f"invalid extraction output: {exc}", response)
        return None

    rejected = 0
    try:
        with conn.begin():
            projected: dict[str, str] = {}
            for ordinal, candidate in enumerate(candidates):
                reason, result, claim_id = None, None, None
                encoded = dumps(candidate)
                try:
                    if "\\u0000" in encoded:
                        raise ValueError("candidate contains a NUL character")
                    json.dumps(candidate, ensure_ascii=False).encode("utf-8")
                    result = interpret(candidate, record, context, config, references)
                    if result["projectable"]:
                        identity = dumps((result["name"], result["resolved_subject_id"], result["value"], result["event_at"]))
                        if identity not in projected:
                            projected[identity] = _project(engine, conn, config, projection, record, result)
                        claim_id = projected[identity]
                except (ValueError, HTTPException, RecursionError) as exc:
                    rejected += 1
                    result = None
                    reason = str(exc.detail) if isinstance(exc, HTTPException) else str(exc)
                conn.execute(text("""
                    INSERT INTO import_candidates (extraction_id, ordinal, candidate_json, interpretation, rejection, claim_id)
                    VALUES (:id, :ordinal, :candidate, CAST(:result AS jsonb), :reason, :claim)
                """), {"id": attempt, "ordinal": ordinal, "candidate": encoded,
                         "result": dumps(result) if result is not None else None, "reason": reason, "claim": claim_id})
            state = "rejected_candidates" if rejected else "accepted"
            conn.execute(text("UPDATE import_extractions SET status = :state WHERE id = :id"), {"id": attempt, "state": state})
            _processed(conn, run_id, record, f"{rejected} candidate(s) rejected" if rejected else None)
    except Exception as exc:
        if conn.invalidated:
            raise
        LOG.error("Import interpretation transaction failed (%s)", type(exc).__name__)
        with conn.begin():
            _failure(conn, attempt, run_id, record, "interpretation could not be persisted", response)
    return None


def _failure(conn: Connection, attempt: str, run_id: str, record: InputRecord, error: str,
             response: str | None = None) -> None:
    conn.execute(text("""
        UPDATE import_extractions SET status = 'failed', error = :error, invalid_output = :output WHERE id = :id
    """), {"id": attempt, "error": error, "output": dumps(response) if response is not None else None})
    _processed(conn, run_id, record, error)


def _project(engine: Engine, conn: Connection, config: dict, projection: str, record: InputRecord,
             result: dict) -> str | None:
    attribution = result["attribution"]
    source_id = attribution["candidate_ids"][0].removeprefix("contact:") if attribution["status"] == "resolved" else None
    correction = None
    if target := result["corrects_record_id"]:
        # Only a verified author and one matching projected claim from the
        # expressly cited record may supersede evidence. No fuzzy matching.
        targets = conn.execute(text("""
            SELECT DISTINCT c.id FROM import_extractions e JOIN import_candidates x ON x.extraction_id = e.id
            JOIN claims c ON c.id = x.claim_id WHERE e.record_id = :target AND c.source_id = :author
            AND c.projection_id = :projection AND c.property_name = :name AND c.resolved_subject_id = :subject
        """), {"target": target, "author": source_id, "projection": projection, "name": result["name"],
                 "subject": result["resolved_subject_id"]}).scalars().all()
        if len(targets) != 1:
            result["correction_status"] = "unresolved"
            return None
        correction = targets[0]
    saved = submit_claim(engine, {"scenario_id": record.scenario, "config_version": config["version"],
                                  "projection_id": projection, "subject_ref": result["resolved_subject_id"],
                                  "property": result["name"], "value": result["value"], "observed_at": result["event_at"],
                                  "recorded_at": iso(utc_now()), "source_id": source_id or "unresolved-import-author",
                                  "provenance": result, "corrects_claim_id": correction},
                         connection=conn, source_available_at=available(record), config=config)
    return saved["claim"]["id"]


def _run(engine: Engine, conn: Connection, run_id: str, scenarios: list[str], config: dict, model: OpenRouter,
         extractor: str, root: Path) -> None:
    stop = None
    with conn:
        try:
            with conn.begin():
                projection = _projection(conn, run_id, config["version"], extractor)
                refs = References(conn, config["version"], scenarios)
            records = _inventory(conn, run_id, scenarios, root)
            records.sort(key=lambda r: (available(r) or datetime.max.replace(tzinfo=UTC), r.path))
            histories = defaultdict(deque)
            for record in records:
                history = histories[record.scenario, record.channel, record.record.conversation]
                source_time = available(record)
                context = list(islice((p for p in reversed(history) if available(p) < source_time), 6)) if source_time else []
                context.reverse()
                stop = _extract(engine, conn, run_id, record, context, config, refs, projection, extractor, model)
                if stop:
                    break
                if source_time and not record.metadata.get("parse_error") and record.metadata.get("record_kind") != "system":
                    history.append(record)
                    # Keep no more than six records strictly earlier than the
                    # current timestamp; ties cannot establish availability.
                    while len(history) > 6 and available(history[6]) < source_time:
                        history.popleft()
        except Exception as exc:
            LOG.error("Import worker failed (%s)", type(exc).__name__)
            if conn.invalidated:
                return
            stop = "processing_failure"
        with conn.begin():
            # Admission waits for the terminal write and both session locks to
            # be released together, not for the run's network or parsing work.
            conn.execute(text(f"SELECT pg_advisory_lock{ADMISSION_LOCK}"))
            conn.execute(text("""
                UPDATE import_extractions SET status = 'failed', error = 'worker stopped during extraction'
                WHERE run_id = :id AND status = 'running'
            """), {"id": run_id})
            conn.execute(text("""
                UPDATE import_run_sources SET status = CASE
                  WHEN jsonb_array_length(errors) > 0 THEN 'incomplete'
                  WHEN processed_count < record_count OR status = 'pending' THEN 'unprocessed'
                  WHEN jsonb_array_length(unavailable) > 0 THEN 'complete_with_unavailable'
                  ELSE 'complete' END WHERE run_id = :id AND status IN ('pending', 'parsed')
            """), {"id": run_id})
            conn.execute(text("""
                UPDATE import_runs SET status = CASE WHEN CAST(:error AS text) IS NOT NULL OR EXISTS (
                  SELECT 1 FROM import_run_sources WHERE run_id = :id AND status NOT IN ('complete', 'complete_with_unavailable')
                ) THEN 'incomplete' ELSE 'complete' END, finished_at = now(), error = :error,
                unconfirmed_usd = unconfirmed_usd + reserved_usd, reserved_usd = 0 WHERE id = :id
            """), {"id": run_id, "error": stop})
