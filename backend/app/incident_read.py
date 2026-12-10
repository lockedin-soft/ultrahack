"""Read the incident projection from accepted import interpretations."""

from dataclasses import asdict, replace
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from .claims import _config, iso
from .incident_actions import actions_at
from .incident_flow import Report, replay
from .incident_people import people_at
from .incident_phases import display_fields
from .incident_site import equipment_states_at, site_diagram
from .incident_sources import IncidentSources
from .import_interpretation import References


_INTERPRETATIONS = text("""
    WITH latest AS (
        SELECT DISTINCT ON (e.record_id) e.id, e.record_id
        FROM import_extractions e
        JOIN import_runs u ON u.id = e.run_id
        JOIN import_records r ON r.id = e.record_id
        WHERE u.projection_id = :projection_id AND r.scenario_id = :scenario_id
          AND e.imported_at <= :known_at AND (r.source_time <= :valid_at OR r.source_time IS NULL)
          AND e.status IN ('accepted', 'rejected_candidates')
        ORDER BY e.record_id, e.imported_at DESC, e.id DESC
    )
    SELECT r.id AS record_id, r.path, r.sha256, r.channel, r.metadata, r.body, r.locator, r.source_time, r.source_time_text,
           c.interpretation,
           (f.id IS NOT NULL AND (f.retracted_at IS NULL OR f.retracted_at > :known_at)) AS active_claim
    FROM latest l
    JOIN import_records r ON r.id = l.record_id
    LEFT JOIN import_candidates c ON c.extraction_id = l.id AND c.interpretation IS NOT NULL
    LEFT JOIN claims f ON f.id = c.claim_id
    ORDER BY r.source_time, r.id, c.ordinal
""")

_REVIEWED_WORKBOOK = text("""
    SELECT DISTINCT ON (r.locator)
           r.id AS record_id, r.path, r.sha256, r.channel, r.metadata, r.body, r.locator, r.source_time_text,
           NULL::jsonb AS interpretation, FALSE AS active_claim,
           CASE WHEN original.projection_id = :projection_id THEN r.imported_at
                ELSE greatest(r.imported_at, receipt.known_at) END AS known_at
    FROM import_records r
    JOIN import_runs original ON original.id = r.first_run_id
    LEFT JOIN LATERAL (
        SELECT min(e.imported_at) AS known_at FROM import_extractions e
        JOIN import_runs u ON u.id = e.run_id
        WHERE e.record_id = r.id AND u.projection_id = :projection_id
          AND e.status IN ('accepted', 'rejected_candidates')
    ) receipt ON TRUE
    WHERE r.scenario_id = :scenario_id AND r.path = :path AND r.sha256 = :sha256
      AND r.locator = ANY(:locators) AND r.imported_at <= :known_at
      AND (original.projection_id = :projection_id OR receipt.known_at <= :known_at)
    ORDER BY r.locator, known_at, r.id
""")


def reviewed_workbook_rows(conn: Connection, sources: IncidentSources, projection_id: str, known_at: datetime):
    workbook = sources.policy.get("workbook", {})
    if not (locators := list(workbook.get("reviewed_openings", {}))):
        return []
    return conn.execute(_REVIEWED_WORKBOOK, {
        "scenario_id": sources.scenario_id, "projection_id": projection_id, "known_at": known_at,
        "path": workbook["path"], "sha256": workbook["sha256"], "locators": locators,
    }).mappings().all()


def reports_from_interpretations(rows, sources: IncidentSources) -> list[Report]:
    reports: dict[str, Report] = {}
    for row in rows:
        report = sources.report(row)
        if report is None:
            continue
        if earlier := reports.get(report.id):
            # Two validated subjects in the same cited statement are one report.
            report = replace(report, subjects=tuple(sorted(set(earlier.subjects + report.subjects))),
                             outage_stations=tuple(sorted(set(earlier.outage_stations + report.outage_stations))))
        reports[report.id] = report
    return list(reports.values())


def incident_sources(conn: Connection, scenario_id: str, projection_id: str) -> IncidentSources:
    version = conn.execute(text("SELECT config_version FROM projections WHERE id = :id"),
                           {"id": projection_id}).scalar_one_or_none()
    if version is None:
        raise HTTPException(404, "projection not found")
    config = _config(conn, version)
    roles = config.get("policies", {}).get("authority", {}).get("source_roles", {})
    return IncidentSources(scenario_id, References(conn, version, [scenario_id]), roles)


def incident_snapshot(conn: Connection, sources: IncidentSources, projection_id: str,
                      valid_at: datetime, known_at: datetime, *, reviewed_rows=None):
    rows = conn.execute(_INTERPRETATIONS, {
        "scenario_id": sources.scenario_id, "projection_id": projection_id,
        "valid_at": valid_at, "known_at": known_at,
    }).mappings().all()
    if reviewed_rows is None:
        reviewed_rows = reviewed_workbook_rows(conn, sources, projection_id, known_at)
    interpreted_ids = {row["record_id"] for row in rows}
    rows.extend(row for row in reviewed_rows if row["known_at"] <= known_at and row["record_id"] not in interpreted_ids)
    reports = reports_from_interpretations(rows, sources)
    incidents, decisions = replay(sources.scenario_id, reports, sources.authorize, as_of=valid_at)
    return incidents, decisions, rows


def read_incidents(engine: Engine, scenario_id: str, projection_id: str,
                   valid_at: datetime, known_at: datetime) -> dict:
    scope = {"scenario_id": scenario_id, "projection_id": projection_id}
    clocks = {"valid_at": valid_at, "known_at": known_at}
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        sources = incident_sources(conn, scenario_id, projection_id)
        incidents, decisions, rows = incident_snapshot(conn, sources, projection_id, **clocks)
    actions = actions_at(rows, incidents, sources, valid_at)
    people = people_at(rows, incidents, sources.references, scenario_id, valid_at)
    references = sources.references.attributes
    equipment_states = equipment_states_at(rows, valid_at)
    cases = []
    for incident in incidents:
        display = display_fields(incident, references)
        cases.append({
            **asdict(incident), "subjects": sorted(incident.subjects),
            "related_incident_ids": sorted(incident.related_incident_ids),
            "actions": actions["incident", incident.id],
            "people": people.get(incident.id, []),
            "site": site_diagram(incident.subjects, references, equipment_states, display["title"]),
            **display,
        })
    return {
        **scope, "valid_at": iso(valid_at), "known_at": iso(known_at),
        "incidents": cases,
        "decisions": [asdict(decision) for decision in decisions],
        "crisis_actions": actions["crisis", None],
        "unassigned_actions": actions["unassigned", None],
    }
