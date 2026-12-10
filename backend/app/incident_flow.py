"""Create incidents by applying authorized, source-backed reports in report-time order."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from hashlib import sha256
from typing import Literal


@dataclass(frozen=True)
class Evidence:
    path: str
    locator: str
    quote: str
    record_id: str | None = None


@dataclass(frozen=True)
class Report:
    id: str
    available_at: datetime
    actor: str
    action: Literal["impact", "update", "close", "observe", "unclear"]
    kind: str
    subjects: tuple[str, ...]
    evidence: Evidence
    follows: str | None = None
    related_subjects: tuple[str, ...] = ()
    occurred_at: datetime | None = None
    reference: str | None = None
    restores_supply: bool = False
    outage_stations: tuple[str, ...] = ()


@dataclass
class Incident:
    id: str
    kind: str
    subjects: set[str]
    trigger: Report
    reports: list[Report] = field(default_factory=list)
    related_incident_ids: set[str] = field(default_factory=set)
    closure: Report | None = None
    reference: str | None = None


@dataclass(frozen=True)
class Decision:
    report: Report
    outcome: Literal["opened", "updated", "closed", "recorded", "review"]
    reason: str
    incident_id: str | None = None


def replay(
    scenario_id: str, reports: list[Report], authorized: frozenset[str] | Callable[[Report], bool],
    *, as_of: datetime | None = None,
) -> tuple[list[Incident], list[Decision]]:
    """Project incidents from stored evidence without changing the report ledger."""
    can_authorize = authorized if callable(authorized) else lambda report: report.actor in authorized
    by_report: dict[str, Incident] = {}
    seen: dict[str, Report] = {}
    incidents: list[Incident] = []
    decisions: list[Decision] = []
    for report in sorted(reports, key=lambda item: (item.available_at, item.id)):
        if as_of is not None and report.available_at > as_of:
            break
        if report.id in seen:
            if report != seen[report.id]:
                raise ValueError(f"Different reports use the same ID: {report.id}")
            continue
        seen[report.id] = report
        if report.action == "observe":
            decisions.append(Decision(report, "recorded", "evidence_only"))
            continue
        if report.occurred_at and report.occurred_at > report.available_at:
            decisions.append(Decision(report, "review", "future_occurrence"))
            continue
        if report.action == "unclear" or not report.subjects or not can_authorize(report):
            decisions.append(Decision(report, "review", "confirmation_required"))
            continue

        active = [incident for incident in incidents if incident.closure is None
                  and (report.kind != "restriction_lifted" or incident.kind == "restriction")]
        if report.follows:
            previous = by_report.get(report.follows)
            if previous is None or previous.closure is not None:
                decisions.append(Decision(report, "review", "continuation_unresolved"))
                continue
            matches = [previous]
        else:
            matches = [incident for incident in active if report.reference and incident.reference == report.reference]
            if not matches:
                matches = [
                    incident for incident in active
                    if incident.subjects.intersection(report.subjects)
                    and (not report.reference or incident.reference is None)
                    and (report.action != "impact" or incident.kind == report.kind)
                ]
        if len(matches) > 1:
            decisions.append(Decision(report, "review", "multiple_active_incidents"))
            continue
        if matches:
            incident = matches[0]
            if report.action == "close":
                if not can_authorize(replace(report, subjects=tuple(sorted(incident.subjects)))):
                    decisions.append(Decision(report, "review", "closure_authority_required"))
                    continue
                incident.closure = report
                decisions.append(Decision(report, "closed", "authorized_closure", incident.id))
            else:
                incident.subjects.update(report.subjects)
                decisions.append(Decision(report, "updated", "existing_incident", incident.id))
        elif report.action == "impact":
            if report.occurred_at is not None and any(
                case.closure and report.occurred_at <= case.closure.available_at
                and case.kind == report.kind and case.subjects.intersection(report.subjects)
                for case in incidents
            ):
                decisions.append(Decision(report, "review", "impact_precedes_existing_closure"))
                continue
            identity = sha256(f"{scenario_id}\0{report.id}".encode()).hexdigest()
            incident = Incident(identity, report.kind, set(report.subjects), report, reference=report.reference)
            incidents.append(incident)
            decisions.append(Decision(report, "opened", "confirmed_operational_impact", incident.id))
        else:
            outcome = "review" if report.action == "close" else "recorded"
            decisions.append(Decision(report, outcome, "no_active_incident"))
            continue
        if incident.reference is None:
            incident.reference = report.reference
        incident.reports.append(report)
        by_report[report.id] = incident
        for related in active:
            if related is incident:
                continue
            if report.restores_supply and (restored := related.subjects.intersection(report.subjects)):
                related.reports.append(replace(report, subjects=tuple(sorted(restored))))
            if related.subjects.intersection(report.related_subjects):
                incident.related_incident_ids.add(related.id)
                related.related_incident_ids.add(incident.id)
    return incidents, decisions
