"""Read the incident projection from accepted import interpretations."""

from dataclasses import asdict, replace
from datetime import datetime
from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.engine import Engine

from .claims import _config, iso
from .incident_flow import Evidence, Report, replay


_INTERPRETATIONS = text("""
    WITH latest AS (
        SELECT DISTINCT ON (e.record_id) e.id, e.record_id
        FROM import_extractions e
        JOIN import_runs u ON u.id = e.run_id
        JOIN import_records r ON r.id = e.record_id
        WHERE u.projection_id = :projection_id AND r.scenario_id = :scenario_id
          AND e.imported_at <= :known_at AND r.source_time <= :valid_at
          AND e.status IN ('accepted', 'rejected_candidates')
        ORDER BY e.record_id, e.imported_at DESC, e.id DESC
    )
    SELECT r.id AS record_id, r.path, r.channel, r.metadata, c.interpretation,
           (f.id IS NOT NULL AND (f.retracted_at IS NULL OR f.retracted_at > :known_at)) AS active_claim
    FROM latest l
    JOIN import_records r ON r.id = l.record_id
    JOIN import_candidates c ON c.extraction_id = l.id AND c.interpretation IS NOT NULL
    LEFT JOIN claims f ON f.id = c.claim_id
    ORDER BY r.source_time, r.id, c.ordinal
""")


def _report(row) -> Report | None:
    result = row["interpretation"]
    if (row["channel"] == "eecomm" or row["metadata"].get("snapshot") or row["metadata"].get("draft")
            or result.get("origin", {}).get("type") in {"copy_of", "snapshot_entry"}
            or result.get("grouping", {}).get("reason") == "non_original_report"):
        return None

    action = None
    kind = result["name"]
    state = result.get("occurrence_state")
    if result["kind"] == "occurrence":
        if state in {"open", "active", "reopened"}:
            action = "impact"
        elif state == "closed":
            action = "close"
        if action and (not result.get("groupable") or not result.get("event_at")):
            action = "unclear"
    elif result["kind"] == "property" and kind == "operating_status" and row["active_claim"]:
        # Status alone can describe scheduled work. Keep it as an update;
        # opening requires a confirmed occurrence from the interpreter.
        action = "update"
    if not action or not result.get("source_available_at"):
        return None

    cite = result["citation"]
    attribution = result.get("attribution", {})
    author_ids = attribution.get("candidate_ids", [])
    actor = author_ids[0] if attribution.get("status") == "resolved" and len(author_ids) == 1 else ""
    reference = result.get("occurrence_reference")
    identity = f"{row['record_id']}\0{cite['start']}\0{cite['end']}\0{action}\0{kind}\0{reference or ''}"
    subject = result.get("resolved_subject_id")
    return Report(
        id=sha256(identity.encode()).hexdigest(),
        available_at=datetime.fromisoformat(result["source_available_at"]),
        actor=actor, action=action, kind=kind, subjects=(subject,) if subject else (),
        evidence=Evidence(row["path"], cite["locator"], cite["quote"], row["record_id"]),
        occurred_at=datetime.fromisoformat(result["event_at"]) if result.get("event_at") else None,
        reference=reference.casefold() if reference else None,
    )


def reports_from_interpretations(rows) -> list[Report]:
    reports: dict[str, Report] = {}
    for row in rows:
        report = _report(row)
        if report is None:
            continue
        if earlier := reports.get(report.id):
            # Two validated subjects in the same cited statement are one report.
            report = replace(report, subjects=tuple(sorted(set(earlier.subjects + report.subjects))))
        reports[report.id] = report
    return list(reports.values())


def read_incidents(engine: Engine, scenario_id: str, projection_id: str,
                   valid_at: datetime, known_at: datetime) -> dict:
    scope = {"scenario_id": scenario_id, "projection_id": projection_id}
    clocks = {"valid_at": valid_at, "known_at": known_at}
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        version = conn.execute(text("SELECT config_version FROM projections WHERE id = :id"),
                               {"id": projection_id}).scalar_one_or_none()
        if version is None:
            raise HTTPException(404, "projection not found")
        references = _config(conn, version)
        roles = references.get("policies", {}).get("authority", {}).get("source_roles", {})
        authorized = frozenset(f"contact:{source}" for source in roles)
        reports = reports_from_interpretations(conn.execute(_INTERPRETATIONS, {**scope, **clocks}).mappings())

    incidents, decisions = replay(scenario_id, reports, authorized, as_of=valid_at)
    return {
        **scope, "valid_at": iso(valid_at), "known_at": iso(known_at),
        "incidents": [
            {**asdict(incident), "subjects": sorted(incident.subjects),
             "related_incident_ids": sorted(incident.related_incident_ids)}
            for incident in incidents
        ],
        "decisions": [asdict(decision) for decision in decisions],
    }
