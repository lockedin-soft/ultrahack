"""Replay workbook actions with source-backed ownership, scope, and status times."""

from collections import defaultdict
from datetime import datetime

from .claims import iso
from .incident_flow import Incident
from .incident_sources import ACTION_SCOPES, IncidentSources, WorkbookAction


def _scope(row, action: WorkbookAction, scopes: set[str], incidents: list[Incident],
           sources: IncidentSources) -> tuple[str, str | None]:
    candidates = [case for case in incidents if case.trigger.available_at <= action.recorded_at]
    if action.sheet:
        reference = f"workbook:{row['path']}:{action.sheet}"
        matches = [case for case in candidates if case.reference == reference]
    else:
        assets = sources.action_assets(action.title)
        if not assets and scopes == {"crisis_action"}:
            return "crisis", None
        # Older extractions recorded the work itself without a scope label.
        # Exact asset matches can supply the link when no scope was recorded.
        incident_scope = not scopes or scopes == {"incident_action"}
        matches = [case for case in candidates if incident_scope and assets and assets <= case.subjects]
    active = [case for case in matches if case.closure is None or case.closure.available_at >= action.recorded_at]
    matches = active or matches
    if len(matches) == 1:
        return "incident", matches[0].id
    return "unassigned", None


def actions_at(rows, incidents: list[Incident], sources: IncidentSources,
               valid_at: datetime) -> dict[tuple[str, str | None], list[dict]]:
    entries = {}
    scopes = defaultdict(set)
    for row in rows:
        record_id = row["record_id"]
        if record_id not in entries:
            entries[record_id] = (row, sources.workbook_action(row))
        interpretation = row["interpretation"] or {}
        citation = interpretation.get("citation", {})
        action = entries[record_id][1]
        if (action and interpretation.get("kind") == "work" and interpretation.get("modality") == "asserted"
                and interpretation.get("name") in ACTION_SCOPES and citation.get("record_id") == record_id
                and action.title in citation.get("quote", "")):
            scopes[record_id].add(interpretation["name"])

    grouped = defaultdict(list)
    open_actions = {}
    visible = ((row, action) for row, action in entries.values() if action and action.recorded_at <= valid_at)
    for row, action in sorted(visible, key=lambda pair: (pair[1].recorded_at, pair[0]["record_id"])):
        record_id = row["record_id"]
        scope, incident_id = _scope(row, action, scopes[record_id], incidents, sources)
        key = (scope, incident_id, action.owner, action.title)
        source = {"record_id": record_id, "path": row["path"], "locator": row["locator"]}
        status_at = action.status_at if action.status_at and action.status_at <= valid_at else None
        status_visible = action.status_at is None or status_at is not None
        earlier = open_actions.get(key)
        if (scope != "unassigned" and action.owner and earlier
                and action.status_at and earlier[0] <= action.status_at):
            if status_at is None:
                continue
            entry = earlier[1]
            entry["sources"].append(source)
            del open_actions[key]
        else:
            entry = {
                "id": record_id, "title": action.title, "owner": action.owner,
                "recorded_at": iso(action.recorded_at), "scope": scope, "incident_id": incident_id,
                "sources": [source], "status_history": [],
            }
            grouped[scope, incident_id].append(entry)
            # Only a single matching earlier open row can be paired with a confirmation.
            if status_visible and action.status in {"open", "in_progress", "prepared"}:
                open_actions[key] = (action.recorded_at, entry) if key not in open_actions else None
        entry.update(reported_status=action.status if status_visible else None,
                     reported_status_text=(action.status_text or None) if status_visible else None,
                     closed_at=iso(status_at))
        if status_at:
            entry["status_history"].append({
                "status": action.status, "at": iso(status_at),
                "available_at": iso(max(action.recorded_at, status_at)), "source": source,
            })
    return grouped
