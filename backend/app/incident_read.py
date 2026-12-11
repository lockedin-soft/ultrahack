"""Read the incident projection from accepted import interpretations."""

from collections.abc import Iterator
from dataclasses import asdict, replace
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.engine import Engine

from .claims import _config, iso
from .incident_actions import actions_at
from .incident_flow import Report, replay
from .incident_people import people_at
from .incident_phases import display_fields
from .incident_site import equipment_states_at, site_diagram
from .incident_sources import IncidentSources
from .import_interpretation import References
from .relevance_store import latest_for_records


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


def read_incidents(engine: Engine, scenario_id: str, projection_id: str,
                   valid_at: datetime, known_at: datetime, *, include_cci_lead: bool = False,
                   include_report_sources: bool = False) -> dict:
    scope = {"scenario_id": scenario_id, "projection_id": projection_id}
    clocks = {"valid_at": valid_at, "known_at": known_at}
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        version = conn.execute(text("SELECT config_version FROM projections WHERE id = :id"),
                               {"id": projection_id}).scalar_one_or_none()
        if version is None:
            raise HTTPException(404, "projection not found")
        references = _config(conn, version)
        roles = references.get("policies", {}).get("authority", {}).get("source_roles", {})
        sources = IncidentSources(scenario_id, References(conn, version, [scenario_id]), roles)
        rows = conn.execute(_INTERPRETATIONS, {**scope, **clocks}).mappings().all()
        snapshot = _incident_snapshot(scenario_id, rows, sources, valid_at)
        assessments = latest_for_records(conn, _cited_record_ids(snapshot), version, known_at)
        if include_report_sources:
            snapshot["report_sources"] = _report_sources(rows, set(_cited_record_ids(snapshot)), sources.references, scenario_id)
        if include_cci_lead:
            leads = []
            for record_id, attributes in sources.references.attributes.items():
                if sources.references.roster_role(scenario_id, record_id) != "CCI lead (Infrastructure)":
                    continue
                entry = {**attributes, **attributes["rosters"][scenario_id]}
                if entry.get("name") and entry.get("crisis_cell") == "CCI":
                    leads.append(entry["name"])
            if len(leads) != 1:
                raise HTTPException(409, "an unambiguous CCI lead is required for the report")
            snapshot["cci_lead"] = leads[0]
    return {**scope, "valid_at": iso(valid_at), "known_at": iso(known_at), **snapshot,
            "relevance_by_record_id": assessments}


def _report_sources(rows, cited_ids: set[str], references: References, scenario_id: str) -> dict:
    channels = {"email": "Email", "whatsapp": "WhatsApp"}
    result = {}
    for row in rows:
        record_id = row["record_id"]
        channel = channels.get(row["channel"])
        if not channel or record_id not in cited_ids or record_id in result:
            continue
        attribution = references.source_author(scenario_id, row["metadata"])
        sender = row["metadata"].get("attribution", {}).get("sender")
        name = None
        if attribution["status"] == "resolved":
            name = references.attributes[attribution["candidate_ids"][0]].get("name")
        result[record_id] = (channel, name or sender or attribution["reported"])
    return result


def _cited_record_ids(snapshot: dict) -> Iterator[str]:
    # Each incident report, including phase markers and closure, has a replay decision.
    for decision in snapshot["decisions"]:
        if (identifier := decision["report"]["evidence"]["record_id"]) is not None:
            yield identifier

    actions = [*snapshot["crisis_actions"], *snapshot["unassigned_actions"]]
    for incident in snapshot["incidents"]:
        actions.extend(incident["actions"])
        for person in incident["people"]:
            if (identifier := person["first_seen_source"]["record_id"]) is not None:
                yield identifier
            for event in (*person["assignments"], *person["presence_history"]):
                yield event["source"]["record_id"]
        if (site := incident["site"]) is not None:
            for group in site["groups"]:
                for node in group["nodes"]:
                    for state in node["states"]:
                        yield state["source"]["record_id"]

    for action in actions:
        # Sources include rows used for action status changes.
        for source in action["sources"]:
            yield source["record_id"]


def _incident_snapshot(scenario_id: str, rows, sources: IncidentSources, valid_at: datetime) -> dict:
    reports = reports_from_interpretations(rows, sources)
    incidents, decisions = replay(scenario_id, reports, sources.authorize, as_of=valid_at)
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
        "incidents": cases,
        "decisions": [asdict(decision) for decision in decisions],
        "crisis_actions": actions["crisis", None],
        "unassigned_actions": actions["unassigned", None],
    }
