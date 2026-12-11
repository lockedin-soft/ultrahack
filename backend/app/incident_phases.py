"""Render incident display fields from the accepted reports and asset references."""

import re
from dataclasses import asdict

from .claims import iso
from .incident_flow import Incident, Report


def _asset_label(subject: str, references: dict) -> str:
    asset = references.get(subject, {})
    if subject.startswith("circuit:"):
        code = asset.get("circuit_id") or next(iter(asset.get("aliases", ())), subject.removeprefix("circuit:"))
        return f"Circuit {code}"
    return asset.get("display_name") or asset.get("station") or subject.removeprefix("station:")


def _station_name(subject: str, references: dict) -> str:
    return references.get(subject, {}).get("station") or re.sub(r"\s+\d+\s*kV$", "", _asset_label(subject, references))


def _title(incident: Incident, references: dict) -> str:
    subject = min(incident.trigger.subjects)
    asset = references.get(subject, {})
    endpoints = [asset.get("from_station_id"), asset.get("to_station_id")]
    if all(endpoint in references for endpoint in endpoints) and endpoints[0] != endpoints[1]:
        location = "–".join(_station_name(endpoint, references) for endpoint in endpoints)
    else:
        location = _asset_label(subject, references)
    kind = "operating restriction" if incident.kind == "restriction" else "outage"
    return f"{location} {kind}"


def _impact_text(report: Report, changed: tuple[str, ...], references: dict) -> str:
    labels = ", ".join(_asset_label(asset, references) for asset in changed)
    if report.kind == "restriction":
        return f"Operating restriction reported at {labels}."
    text = []
    circuits = [asset for asset in changed if asset.startswith("circuit:")]
    if circuits:
        text.append(f"{', '.join(_asset_label(asset, references) for asset in circuits)} went out.")
    stations = [asset for asset in changed if asset in report.outage_stations]
    if stations:
        text.append(f"{', '.join(_station_name(asset, references) for asset in stations)} lost power.")
    return " ".join(text) or f"Outage reported at {labels}."


def _restoration_text(report: Report, changed: tuple[str, ...], references: dict) -> str:
    labels = ", ".join(_asset_label(asset, references) for asset in changed)
    if report.kind == "restriction_lifted":
        return f"Switching available again at {labels}."
    stations = [asset for asset in report.subjects if asset.startswith("station:")]
    circuits = [asset for asset in report.subjects if asset.startswith("circuit:")]
    if len(stations) == len(circuits) == 1:
        circuit = references.get(circuits[0], {})
        if stations[0] in {circuit.get("from_station_id"), circuit.get("to_station_id")}:
            station = _station_name(stations[0], references)
            code = _asset_label(circuits[0], references).removeprefix("Circuit ")
            return f"{station} regained power as circuit {code} returned to service."
    return f"{labels} returned to service."


def display_fields(incident: Incident, references: dict) -> dict:
    markers = []
    states: dict[str, str] = {}
    earthed: set[str] = set()
    reports = sorted(incident.reports, key=lambda report: (report.occurred_at or report.available_at,
                                                          report.available_at, -len(report.subjects), report.id))
    for report in reports:
        if report.kind == "earthed_at_both_ends":
            grounded = [asset for asset in report.subjects if states.get(asset) == "out" and asset not in earthed]
            if grounded:
                earthed.update(grounded)
                labels = ", ".join(_asset_label(asset, references) for asset in grounded)
                markers.append({"at": iso(report.occurred_at or report.available_at),
                                "available_at": iso(report.available_at), "state": "out",
                                "text": f"{labels} earthed at both ends.", "report_id": report.id,
                                "source": asdict(report.evidence)})
            continue
        if report.action == "impact":
            state = "at_risk" if report.kind == "restriction" else "out"
        elif report.action == "update" and (report.restores_supply or report.kind == "restriction_lifted"):
            state = "restored"
        else:
            continue
        changed = tuple(asset for asset in report.subjects if states.get(asset) != state
                        and (report.kind != "restriction_lifted" or states.get(asset) == "at_risk"))
        if not changed:
            continue
        states.update(dict.fromkeys(changed, state))
        if state == "restored":
            earthed.difference_update(changed)
            description = _restoration_text(report, changed, references)
            still_out = [_asset_label(asset, references) for asset, current in sorted(states.items()) if current == "out"]
            if still_out:
                verb = "remains" if len(still_out) == 1 else "remain"
                description += f" {', '.join(still_out)} {verb} out of service."
        else:
            description = _impact_text(report, changed, references)
            if report.id == incident.trigger.id:
                description = f"Incident opened. {description}"
        remaining_states = states.values()
        incident_state = "out" if "out" in remaining_states else "at_risk" if "at_risk" in remaining_states else "restored"
        markers.append({"at": iso(report.occurred_at or report.available_at), "available_at": iso(report.available_at),
                        "state": incident_state, "text": description, "report_id": report.id, "source": asdict(report.evidence)})
    closure = incident.closure
    return {"title": _title(incident, references), "phase_markers": markers,
            "closed_at": iso(closure.occurred_at or closure.available_at) if closure else None}
