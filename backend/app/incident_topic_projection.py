"""Build and persist incident topic decisions from imported S1 evidence."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Protocol

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from .claims import dumps, iso
from .incident_read import incident_snapshot, incident_sources, reviewed_workbook_rows
from .incident_topic_claims import cited_claims, passage_claims
from .incident_topic_discovery import (
    MAX_SOURCE_CHARS,
    VERSION,
    Discovery,
    TopicRecord,
    system_references,
)

S1 = "SYN-2027-S1"

_PENDING = text("""
    WITH receipts AS (
        SELECT e.record_id, min(e.imported_at) AS known_at
        FROM import_extractions e
        JOIN import_runs u ON u.id = e.run_id
        WHERE u.projection_id = :projection_id AND e.imported_at <= :known_at
          AND e.status IN ('accepted', 'rejected_candidates')
        GROUP BY e.record_id
    )
    SELECT r.*, CASE WHEN r.id = ANY(:reviewed) AND original.projection_id = :projection_id
                     THEN r.imported_at
                     ELSE greatest(receipts.known_at, r.imported_at) END AS available_known_at
    FROM import_records r JOIN import_runs original ON original.id = r.first_run_id
    LEFT JOIN receipts ON r.id = receipts.record_id
    WHERE r.scenario_id = :scenario_id AND r.imported_at <= :known_at
      AND (receipts.known_at IS NOT NULL OR (r.id = ANY(:reviewed) AND original.projection_id = :projection_id))
      AND NOT EXISTS (
          SELECT 1 FROM incident_topic_events t
          WHERE t.scenario_id = r.scenario_id AND t.projection_id = :projection_id AND t.record_id = r.id
      )
    ORDER BY available_known_at, r.source_time NULLS LAST, r.id
""")
_INSERT = text("""
    INSERT INTO incident_topic_events
        (projection_id, scenario_id, record_id, valid_at, known_at, version, decisions)
    VALUES (:projection_id, :scenario_id, :record_id, :valid_at, :known_at, :version, CAST(:decisions AS jsonb))
""")
_EVENTS = """
    SELECT record_id, valid_at, known_at, version, decisions FROM incident_topic_events
    WHERE projection_id = :projection_id AND scenario_id = :scenario_id
"""


class TopicModel(Protocol):
    version: str

    def estimate(self, messages: list[dict[str, str]]) -> Decimal: ...
    def complete(self, messages: list[dict[str, str]]) -> tuple[str, Decimal]: ...


class BudgetReached(ValueError):
    pass


@dataclass
class ModelBudget:
    model: TopicModel
    limit: Decimal
    spent: Decimal = Decimal(0)

    def complete(self, messages: list[dict[str, str]]) -> str:
        bound = self.model.estimate(messages)
        if not bound.is_finite() or bound < 0:
            raise ValueError("Invalid topic completion preflight cost")
        if self.spent + bound > self.limit:
            raise BudgetReached("Topic projection would exceed its model budget")
        output, cost = self.model.complete(messages)
        if not cost.is_finite() or cost < 0 or cost > bound:
            raise ValueError("Topic completion charge outside its preflight bound")
        self.spent += cost
        return output


def topic_events(conn: Connection, scope: dict, *, cutoff: bool = True):
    filters = " AND valid_at <= :valid_at AND known_at <= :known_at" if cutoff else ""
    return conn.execute(text(_EVENTS + filters + " ORDER BY known_at, valid_at, record_id"), scope).mappings().all()


def _reviewed_openings(sources, reviewed_rows) -> list:
    return [(row["known_at"], report) for row in reviewed_rows
            if (report := sources.reviewed_workbook_opening(row)) and sources.authorize(report)]


def _pending_records(conn: Connection, scope: dict, known_at: datetime, openings: list):
    params = {**scope, "known_at": known_at, "reviewed": [report.evidence.record_id for _, report in openings]}
    return conn.execute(_PENDING, params).mappings()


def _source_time(row, sources) -> datetime | None:
    meta = row["metadata"]
    if not row["body"].strip() or any(meta.get(flag) for flag in ("parse_error", "row_hidden", "unsupported_content")):
        return None
    workbook = sources.workbook_entry(row)
    if workbook:
        return workbook.at
    return None if meta.get("time_uncertainty") else row["source_time"]


def projection_status(conn: Connection, scope: dict, sources, reviewed_rows, *, visible: bool) -> str:
    if not visible and not conn.execute(text("""
        SELECT EXISTS (SELECT 1 FROM incident_topic_events
                       WHERE scenario_id = :scenario_id AND projection_id = :projection_id)
    """), scope).scalar_one():
        return "not_generated"
    # Check unprocessed inputs rather than the most recent saved event. A
    # budget stop or a new backdated receipt can leave a gap behind that event.
    openings = _reviewed_openings(sources, reviewed_rows)
    for row in _pending_records(conn, scope, scope["known_at"], openings):
        source_time = _source_time(row, sources)
        if source_time is not None and _reviewed_opening_cutoff(
            row["body"], source_time, openings, row["available_known_at"],
        ) <= scope["valid_at"]:
            return "partial"
    return "ready"


def project_topics(engine: Engine, scenario_id: str, projection_id: str, model: TopicModel,
                   budget: Decimal, known_at: datetime) -> dict:
    if scenario_id != S1:
        raise ValueError(f"Topic projection is available for {S1}")
    if not budget.is_finite() or budget < 0:
        raise ValueError("Topic projection requires a finite, nonnegative budget")
    version = f"{VERSION}:{model.version}"
    scope = {"projection_id": projection_id, "scenario_id": scenario_id}
    allowance = ModelBudget(model, budget)

    # Take the scope lock before establishing the repeatable-read snapshot.
    # Readers see the previous projection until this batch commits.
    with engine.connect() as session:
        lock_key = f"incident-topics:{scenario_id}:{projection_id}"
        lock_args = {"scope_key": lock_key}
        locked = session.execute(text("SELECT pg_try_advisory_lock(hashtextextended(:scope_key, 0))"), lock_args).scalar_one()
        session.commit()
        if not locked:
            raise ValueError("Topic projection is already running for this scenario and projection")
        try:
            conn = session.execution_options(isolation_level="REPEATABLE READ")
            with conn.begin():
                processed, complete = _project(conn, scope, known_at, version, allowance)
        finally:
            session.execute(text("SELECT pg_advisory_unlock(hashtextextended(:scope_key, 0))"), lock_args)
            session.commit()
    return {**scope, "version": version, "processed": processed, "complete": complete, "charged_usd": str(allowance.spent),
            "input_known_at": iso(known_at)}


def _project(conn: Connection, scope: dict, known_at: datetime, version: str,
             allowance: ModelBudget) -> tuple[int, bool]:
    sources = incident_sources(conn, **scope)
    saved = topic_events(conn, scope, cutoff=False)
    if any(row["version"] != version for row in saved):
        raise ValueError("Topic model or prompt version differs from the saved projection")
    history = [(row["valid_at"], row["known_at"], row["decisions"]) for row in saved]
    last_known = saved[-1]["known_at"] if saved else None
    reviewed = reviewed_workbook_rows(conn, sources, scope["projection_id"], known_at)
    openings = _reviewed_openings(sources, reviewed)
    processed = 0
    for row in _pending_records(conn, scope, known_at, openings):
        valid_at = _source_time(row, sources)
        if valid_at is None:
            continue
        recorded = row["available_known_at"]
        if last_known is not None and recorded < last_known:
            recorded = last_known + timedelta(microseconds=1)
        record = TopicRecord(row["id"], scope["scenario_id"], row["path"], row["locator"],
                             row["channel"], row["conversation"], row["body"], valid_at, row["metadata"])
        association_valid_at = _reviewed_opening_cutoff(record.body, valid_at, openings, row["available_known_at"])
        incidents, reports, _ = incident_snapshot(conn, sources, scope["projection_id"],
                                                  association_valid_at, row["available_known_at"],
                                                  reviewed_rows=reviewed)
        prior = [
            item for visible_at, learned_at, entries in history
            if visible_at <= association_valid_at and learned_at <= row["available_known_at"]
            for item in entries
        ]
        discovery = Discovery(record, sources.references, incidents, reports, prior)
        if not discovery.displayed:
            decisions = discovery.unmatched("no_verified_incident_context")
        elif len(record.body) > MAX_SOURCE_CHARS:
            decisions = discovery.unmatched("record_exceeds_topic_context_limit")
        else:
            try:
                decisions = discovery.decode(allowance.complete(discovery.request()))
            except BudgetReached:
                return processed, False
        if decisions:
            ids = sorted({item["source"]["record_id"] for item in decisions})
            claims = cited_claims(conn, {**scope, "valid_at": valid_at, "known_at": row["available_known_at"]}, ids)
            for item in decisions:
                item["claim_ids"] = sorted(claim["id"] for claim in passage_claims(item["source"], claims))
        conn.execute(_INSERT, {**scope, "record_id": record.id, "valid_at": association_valid_at, "known_at": recorded,
                               "version": version, "decisions": dumps(decisions)})
        history.append((association_valid_at, recorded, decisions))
        last_known = recorded
        processed += 1
    return processed, True


def _reviewed_opening_cutoff(body: str, source_time: datetime, openings: list, known_at: datetime) -> datetime:
    # A discussion can refer to an event before its reviewed opening, such as a
    # forecast. The link first appears when the incident itself is visible.
    matching = [report.available_at for learned, report in openings
                if learned <= known_at and timedelta(0) < report.available_at - source_time <= timedelta(hours=1)
                and system_references(body, report.subjects)]
    return matching[0] if len(matching) == 1 else source_time
