"""Build incident diagrams from grid references and cited equipment observations."""

from collections import defaultdict
from datetime import datetime

from .claims import iso
from .equipment_observations import EQUIPMENT_STATES


def equipment_states_at(rows, valid_at: datetime) -> dict[str, list[dict]]:
    states = defaultdict(list)
    seen = set()
    for row in rows:
        report = row["interpretation"] or {}
        name = report.get("name")
        if (report.get("kind") != "equipment" or name not in EQUIPMENT_STATES or not report.get("component")
                or report.get("grouping", {}).get("reason") == "non_original_report"):
            continue
        at = datetime.fromisoformat(report["event_at"])
        available_at = datetime.fromisoformat(report["source_available_at"])
        if max(at, available_at) > valid_at:
            continue
        asset = report["resolved_subject_id"]
        cite = report["value_citation"]
        identity = (asset, row["record_id"], cite["start"], cite["end"], name, report["component"].casefold())
        if identity in seen:
            continue
        seen.add(identity)
        state, status = EQUIPMENT_STATES[name]
        states[asset].append({
            "at": iso(at), "available_at": iso(available_at), "state": state, "status": status,
            "component": report["component"], "component_type": report["component_type"], "detail": cite["quote"],
            "source": {"record_id": row["record_id"], "path": row["path"], "locator": cite["locator"],
                       "quote": cite["quote"]},
        })
    for history in states.values():
        history.sort(key=lambda item: (datetime.fromisoformat(item["at"]),
                                       datetime.fromisoformat(item["available_at"]), item["source"]["record_id"]))
    return states


def site_diagram(subjects: set[str], references: dict, states: dict[str, list[dict]], title: str) -> dict | None:
    stations = {key: attrs for key, attrs in references.items() if key.startswith("station:")}
    branches = {
        key: (attrs["from_station_id"], attrs["to_station_id"])
        for key, attrs in references.items()
        if key.startswith("circuit:") and attrs.get("from_station_id") in stations
        and attrs.get("to_station_id") in stations
    }
    incident_branches = subjects.intersection(branches)
    anchor_stations = subjects.intersection(stations)
    anchor_stations.update(endpoint for key in incident_branches for endpoint in branches[key])
    if not anchor_stations:
        return None

    sites = {stations[key]["site_id"] for key in anchor_stations if stations[key].get("site_id")}
    members = {key for key, attrs in stations.items() if attrs.get("site_id") in sites} | anchor_stations
    local_branches = {
        key for key, (start, end) in branches.items()
        if start in members and end in members and stations[start].get("site_id") in sites
        and stations[start]["site_id"] == stations[end].get("site_id")
    }
    groups = {}
    links = []
    for key in sorted(members, key=lambda member: (stations[member].get("display_name", ""), member)):
        attrs = stations[key]
        group_id = attrs.get("site_id") or key
        group = groups.setdefault(group_id, {
            "id": group_id, "label": attrs.get("station") or attrs.get("display_name") or key, "nodes": [],
        })
        group["nodes"].append({
            "id": key, "label": attrs.get("display_name") or key, "kind": attrs.get("node_kind") or "station",
            "states": states.get(key, []),
        })

    branch_nodes = []
    for key in sorted(incident_branches | local_branches):
        attrs = references[key]
        start, end = branches[key]
        node = {"id": key, "label": attrs.get("circuit_id") or key, "kind": attrs.get("kind") or "circuit",
                "states": states.get(key, [])}
        if key in local_branches:
            nodes = groups[stations[start]["site_id"]]["nodes"]
            first_endpoint = next(index for index, member in enumerate(nodes) if member["id"] in (start, end))
            nodes.insert(first_endpoint + 1, node)
        else:
            branch_nodes.append(node)
        links.extend(((start, key), (key, end)))

    if branch_nodes:
        groups["circuits"] = {"id": "circuits", "label": "Circuits", "nodes": branch_nodes}
    return {"title": title, "groups": list(groups.values()), "links": links}
