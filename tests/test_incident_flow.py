from datetime import UTC, datetime, timedelta
from dataclasses import replace
import json
from pathlib import Path

from backend.app.incident_flow import Evidence, Report, replay
from backend.app.incident_phases import display_fields
from backend.import_dataset import DEFAULT_ROOT
from backend.replay_incidents import replay_source_reports


def report(number, action, subjects, *, actor="control-room", kind="loss", follows=None, related=()):
    return Report(
        id=f"report-{number}", available_at=datetime(2030, 3, 10, tzinfo=UTC) + timedelta(minutes=number),
        actor=actor, action=action, kind=kind, subjects=tuple(subjects),
        evidence=Evidence("reports.json", str(number), "Operator report."),
        follows=follows, related_subjects=related,
    )


def test_confirmed_impact_continuation_and_close():
    uncertain = report(1, "impact", ["asset:a"], actor="unverified")
    confirmed = report(2, "impact", ["asset:a"])
    continuing = report(3, "impact", ["asset:b"], follows=confirmed.id)
    separate = report(4, "impact", ["asset:c"], kind="restriction", related=("asset:a",))
    restored = report(5, "update", ["asset:a"])
    closure = report(6, "close", ["asset:a"])
    inputs = [closure, restored, separate, continuing, uncertain, confirmed, confirmed]

    before_close, _ = replay("exercise", inputs, frozenset({"control-room"}), as_of=restored.available_at)
    assert before_close[0].closure is None
    incidents, decisions = replay("exercise", inputs, frozenset({"control-room"}))
    assert [decision.outcome for decision in decisions] == ["review", "opened", "updated", "opened", "updated", "closed"]
    first, second = incidents
    assert first.id == before_close[0].id and first.trigger == confirmed
    assert first.subjects == {"asset:a", "asset:b"} and first.closure == closure
    assert second.subjects == {"asset:c"} and second.closure is None
    assert first.related_incident_ids == {second.id} and second.related_incident_ids == {first.id}


def test_overlap_keeps_distinct_cases_for_review():
    first = report(1, "impact", ["a"])
    second = report(2, "impact", ["b"])
    both = report(3, "impact", ["a", "b"])
    incidents, decisions = replay("exercise", [first, second, both], frozenset({"control-room"}))
    assert len(incidents) == 2
    assert decisions[-1].outcome == "review"
    assert decisions[-1].reason == "multiple_active_incidents"


def test_partial_recovery_keeps_incident_out_until_remaining_circuit_returns():
    trip = report(1, "impact", ["circuit:a", "circuit:b"])
    first = replace(report(2, "update", ["circuit:a"]), restores_supply=True)
    last = replace(report(3, "update", ["circuit:b"]), restores_supply=True)
    (incident,), _ = replay("exercise", [trip, first, last], frozenset({"control-room"}))
    markers = display_fields(incident, {})["phase_markers"]
    assert [(marker["state"], marker["text"]) for marker in markers] == [
        ("out", "Incident opened. Circuit a, Circuit b went out."),
        ("out", "Circuit a returned to service. Circuit b remains out of service."),
        ("restored", "Circuit b returned to service."),
    ]


def test_original_s1_replay_has_source_backed_triggers_and_one_explicit_closure():
    review = Path(__file__).with_name("fixtures") / "s1-incident-report-review.json"
    result = replay_source_reports(DEFAULT_ROOT, "SYN-2027-S1", json.loads(review.read_bytes()))
    assert result["source_records_read"] == 569
    assert result["source_records_reviewed"] == 29

    incidents = {case["trigger"]["evidence"]["locator"]: case for case in result["incidents"]}
    assert len(incidents) == 9
    arlon = incidents["'SUD 220.142-143 Arlon'!3:3"]
    bastogne = incidents["'SUD Bastogne 220 kV'!2:2"]
    assert arlon["subjects"] == {"circuit:243-328", "circuit:243-328-2"}
    assert bastogne["trigger"]["available_at"].isoformat() == "2027-01-19T14:25:00+00:00"
    assert bastogne["related_incident_ids"] == {arlon["id"]}
    kempen = incidents["'Kempen 150.157-158'!2:2"]
    assert kempen["subjects"] == {"circuit:389-411", "circuit:389-411-2", "station:411"}
    assert kempen["closure"]["available_at"].isoformat() == "2027-01-19T18:10:00+00:00"
    assert sum(case["closure"] is not None for case in incidents.values()) == 1


def test_explicit_report_reference_can_extend_an_incident_to_another_asset():
    opened = replace(report(1, "impact", ["a"]), reference="ext-17")
    extension = replace(report(2, "impact", ["b"]), reference="ext-17")
    independent = replace(report(3, "impact", ["b"]), reference="ext-18")
    incidents, decisions = replay("exercise", [opened, extension, independent], frozenset({"control-room"}))
    assert [decision.outcome for decision in decisions] == ["opened", "updated", "opened"]
    assert incidents[0].subjects == {"a", "b"}
    assert incidents[1].subjects == {"b"}
