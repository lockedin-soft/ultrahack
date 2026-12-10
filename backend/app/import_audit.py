"""Read-only access to the source records and responses used in import audits."""

from __future__ import annotations

import json
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import Engine, text

from .relevance_store import latest_for_records

AuditOutcome = Literal["all_rejected", "empty_response"]

_RECORD_PAGE = text("""
    WITH page AS (
        SELECT e.id, e.record_id, e.status, e.interpretation_key, e.context_ids, e.error, e.tool_arguments
        FROM import_extractions e
        JOIN import_records r ON r.id = e.record_id
        WHERE e.run_id = :run_id
          AND (CAST(:scenario_id AS text) IS NULL OR r.scenario_id = :scenario_id)
          AND (CAST(:after AS text) IS NULL OR e.id > :after)
          AND (
            (:outcome = 'empty_response' AND e.status = 'accepted' AND NOT EXISTS (
                SELECT 1 FROM import_candidates c WHERE c.extraction_id = e.id
            ))
            OR (:outcome = 'all_rejected' AND e.status = 'rejected_candidates' AND EXISTS (
                SELECT 1 FROM import_candidates c WHERE c.extraction_id = e.id AND c.rejection IS NOT NULL
            ) AND NOT EXISTS (
                SELECT 1 FROM import_candidates c WHERE c.extraction_id = e.id AND c.rejection IS NULL
            ))
          )
        ORDER BY e.id
        LIMIT :page_size
    )
    SELECT to_jsonb(r) AS record, to_jsonb(p) AS extraction,
           COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'ordinal', c.ordinal, 'candidate', CAST(c.candidate_json AS jsonb),
                   'rejection', c.rejection, 'interpretation', c.interpretation, 'claim_id', c.claim_id
               ) ORDER BY c.ordinal)
               FROM import_candidates c WHERE c.extraction_id = p.id
           ), '[]'::jsonb) AS proposals,
           COALESCE((
               SELECT jsonb_agg(to_jsonb(prior) ORDER BY ids.ordinal)
               FROM jsonb_array_elements_text(p.context_ids) WITH ORDINALITY AS ids(record_id, ordinal)
               JOIN import_records prior ON prior.id = ids.record_id
                 AND prior.scenario_id = r.scenario_id
                 AND prior.channel = r.channel
                 AND prior.conversation = r.conversation
           ), '[]'::jsonb) AS preceding
    FROM page p
    JOIN import_records r ON r.id = p.record_id
    ORDER BY p.id
""")


def read_import_audit(
    engine: Engine, run_id: UUID, outcome: AuditOutcome, scenario_id: str | None, after: UUID | None, limit: int,
) -> dict:
    run_key = str(run_id)
    with engine.connect().execution_options(isolation_level="REPEATABLE READ", postgresql_readonly=True) as conn:
        run = conn.execute(text("""
            SELECT id, projection_id, config_version, extractor_version FROM import_runs WHERE id = :run_id
        """), {"run_id": run_key}).mappings().one_or_none()
        if run is None:
            raise HTTPException(404, "import run not found")
        page = conn.execute(_RECORD_PAGE, {
            "run_id": run_key, "outcome": outcome, "scenario_id": scenario_id,
            "after": str(after) if after is not None else None, "page_size": limit + 1,
        }).mappings().all()
        record_ids = (record["id"] for row in page[:limit] for record in (row["record"], *row["preceding"]))
        assessments = latest_for_records(conn, record_ids, run["config_version"])

    records = []
    for row in page[:limit]:
        for record in (row["record"], *row["preceding"]):
            record["relevance"] = assessments.get(record["id"])
        extraction = row["extraction"]
        stored_arguments = extraction.pop("tool_arguments")
        extraction["tool_arguments"] = json.loads(stored_arguments) if stored_arguments is not None else None
        records.append(dict(row))
    return {
        "run": dict(run), "outcome": outcome, "records": records,
        "next_after": records[-1]["extraction"]["id"] if len(page) > limit else None,
    }
