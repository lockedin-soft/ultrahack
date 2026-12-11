from dataclasses import replace
from datetime import UTC, datetime, timedelta
from hashlib import sha256
import json
from types import SimpleNamespace

from backend.app.import_interpretation import References
from backend.app.incident_actions import actions_at
from backend.app.incident_flow import replay
from backend.app.incident_phases import display_fields
from backend.app.incident_read import reports_from_interpretations
from backend.app.incident_sources import IncidentSources
from backend.import_dataset import DEFAULT_ROOT, SCENARIOS, parse_dataset_source


S1 = "SYN-2027-S1"


def reference(ref, kind, aliases, **attributes):
    return {"record_id": ref, "reference_id": ref, "record_type": kind,
            "aliases_json": json.dumps(aliases), "attributes_json": json.dumps(attributes)}


def sources():
    rows = [
        reference("contact:south", "contact", ["South lead"],
                  rosters={S1: {}}, role="Regional crisis cell lead South"),
        reference("station:city", "station", ["City", "City 220 kV"], region="Wallonia", display_name="City 220 kV"),
        reference("station:end", "station", ["End"], region="Wallonia"),
        reference("station:north", "station", ["Balen-Noord"], region="Flanders", display_name="Balen-Noord 150 kV"),
        reference("circuit:north", "circuit", ["150.158"], from_station_id="station:north", to_station_id="station:north"),
        reference("circuit:nevele", "circuit", ["380.141"], circuit_id="380.141",
                  from_station_id="station:north", to_station_id="station:north"),
        reference("station:bastogne", "station", ["Bastogne 220 kV"], region="Wallonia", display_name="Bastogne 220 kV"),
        reference("circuit:la-roche", "circuit", ["220.135"], from_station_id="station:bastogne", to_station_id="station:end"),
        reference("circuit:a", "circuit", ["220.142", "220.142/143"], circuit_group="220.142/143",
                  from_station_id="station:city", to_station_id="station:end"),
        reference("circuit:b", "circuit", ["220.143", "220.142/143"], circuit_group="220.142/143",
                  from_station_id="station:city", to_station_id="station:end"),
    ]
    conn = SimpleNamespace(execute=lambda *_: SimpleNamespace(mappings=lambda: rows))
    return IncidentSources(S1, References(conn, "test-config", [S1]), {})


def report_row(body, subject, state="active", groupable=True, subject_id=None):
    instant = "2027-01-19T14:12:00Z"
    return {
        "channel": "teams", "metadata": {}, "path": "teams/General.json",
        "record_id": "claim", "body": body, "active_claim": False,
        "interpretation": {
            "kind": "occurrence", "name": "equipment_failure", "modality": "observed",
            "source_available_at": instant, "event_at": instant,
            "subject": subject, "resolved_subject_id": subject_id,
            "resolved_subject_type": "station" if subject_id else None,
            "occurrence_state": state, "groupable": groupable,
            "citation": {"start": 0, "end": len(body), "locator": "/messages/1", "quote": body},
            "attribution": {"status": "resolved", "candidate_ids": ["contact:south"]},
        },
    }


def test_one_confirmed_report_resolves_multiple_circuits_and_checks_each_area():
    source = sources()
    report = source.report(report_row("220.142 ET 220.143 déclenchés, réenclenchement échoué.", "220.142 ET 220.143"))
    assert report.subjects == ("circuit:a", "circuit:b")
    assert source.authorize(report)
    assert not source.authorize(replace(report, subjects=("circuit:a", "station:north")))
    assert not source.authorize(replace(report, actor="contact:unverified"))


def test_one_source_with_different_circuit_statuses_does_not_restore_the_outage():
    source = sources()
    opened = report_row("220.142 tripped.", "220.142")
    opened["record_id"] = "opening"
    body = "220.142 tripped. 220.143 remains in service."
    rows = [opened]
    for asset, status in (("circuit:a", "out_of_service"), ("circuit:b", "in_service")):
        row = report_row(body, "220.142 and 220.143", subject_id=asset)
        row["active_claim"] = True
        row["interpretation"].update(
            kind="property", name="operating_status", value=status, resolved_subject_type="circuit",
            source_available_at="2027-01-19T14:13:00Z", event_at="2027-01-19T14:13:00Z",
        )
        rows.append(row)

    for statuses in (rows, [opened, rows[2], rows[1]]):
        reports = reports_from_interpretations(statuses, source)
        incidents, _ = replay(S1, reports, source.authorize)
        incident, = incidents
        assert incident.subjects == {"circuit:a"}
        assert [p["state"] for p in display_fields(incident, source.references.attributes)["phase_markers"]] == ["out"]


def test_confirmed_capability_loss_opens_case_and_hypothetical_loss_goes_to_review():
    source = sources()
    loss = "City 220 kV: sectionneurs gelés, pas de manoeuvre possible à distance."
    issue = source.report(report_row(loss, "City 220 kV", groupable=False, subject_id="station:city"))
    assert (issue.action, issue.kind) == ("impact", "restriction")
    hypothetical = "If City 220 kV has remote switching unavailable, call dispatch."
    review = source.report(report_row(hypothetical, "City 220 kV", groupable=False, subject_id="station:city"))
    assert review.action == "unclear"


def test_place_in_road_direction_does_not_open_a_station_outage():
    source = sources()
    report = source.report(report_row(
        "Police report a cable on the road towards City near End.", "City", subject_id="station:city",
    ))
    incidents, decisions = replay(S1, [report], source.authorize)
    assert incidents == []
    assert decisions[0].outcome == "review"


def test_shared_restoration_updates_station_case_without_transferring_circuit():
    source = sources()
    circuit = source.report(report_row("150.158 out of service.", "150.158"))
    station = source.report(report_row("Balen-Noord spanningsloos.", "Balen-Noord", subject_id="station:north"))
    instant = circuit.available_at
    circuit = replace(circuit, id="circuit", actor="workbook:CCNO", reference="regional-log")
    station = replace(station, id="station", actor="workbook:CCNO", available_at=instant + timedelta(minutes=1))
    recovery = replace(circuit, id="recovery", action="update", restores_supply=True,
                       subjects=("circuit:north", "station:north"), available_at=instant + timedelta(minutes=2))
    incidents, _ = replay(S1, [circuit, station, recovery], source.authorize)
    assert len(incidents) == 2
    assert incidents[1].subjects == {"station:north"}
    assert incidents[1].reports[-1].id == recovery.id
    assert incidents[1].reports[-1].subjects == ("station:north",)
    assert incidents[1].closure is None


def test_recovery_updates_an_incident_and_a_transient_trip_stays_evidence():
    source = sources()
    opened = source.report(report_row("220.142 déclenché, réenclenchement échoué.", "220.142"))
    instant = opened.available_at
    recovery = source.report(report_row("220.142 restored.", "220.142", state="closed"))
    transient = source.report(report_row("220.142 déclenché et réenclenché OK.", "220.142", state="open"))
    assert recovery.action == "update"
    assert transient.action == "observe"
    incidents, decisions = replay(S1, [
        replace(transient, id="transient", available_at=instant - timedelta(minutes=1)),
        opened,
        replace(recovery, id="recovery", available_at=instant + timedelta(minutes=1)),
    ], source.authorize)
    assert [decision.outcome for decision in decisions] == ["recorded", "opened", "updated"]
    assert incidents[0].closure is None


def test_original_workbook_closure_uses_exercise_date_and_explicit_marker():
    scope = sources()
    workbook = scope.policy["workbook"]
    filename = DEFAULT_ROOT / workbook["path"]
    raw = filename.read_bytes()
    records = parse_dataset_source(DEFAULT_ROOT, filename, "logging", raw)
    kempen = {r.source_time_text: r for r in records if r.conversation == "Kempen 150.157-158"}
    def row(record):
        return {"channel": "logging", "path": workbook["path"], "sha256": sha256(raw).hexdigest(),
                "record_id": record.locator, "body": record.body, "metadata": record.metadata,
                "source_time_text": record.source_time_text, "locator": record.locator, "interpretation": None}
    second_loss = row(kempen["16u24"])
    second_loss["interpretation"] = {"kind": "occurrence", "modality": "observed",
                                    "occurrence_state": "open", "groupable": True,
                                    "resolved_subject_type": "station", "resolved_subject_id": "station:north"}
    confirmed = scope.report(second_loss)
    assert confirmed.action == "impact"
    assert confirmed.subjects == ("circuit:north", "station:north")
    assert scope.authorize(confirmed)
    second_loss["interpretation"]["groupable"] = False
    second_loss["interpretation"]["qualifier"] = "overbelasting na 157 + ijsafzetting"
    assert scope.report(second_loss) == confirmed
    second_loss["interpretation"]["occurrence_state"] = None
    assert scope.report(second_loss) == confirmed
    states = scope.workbook_operating_states(second_loss)
    assert {(item.asset_id, state) for item, state in states} == {
        ("circuit:north", "out_of_service"), ("station:north", "out_of_service"),
    }
    station_scope, _ = next(pair for pair in states if pair[0].asset_id == "station:north")
    assert second_loss["body"][station_scope.start:station_scope.end] == "Balen-Noord spanningsloos"
    recovered = row(kempen["18u52"])
    closed = row(kempen["19u10"])
    assert scope.report(recovered) is None
    recovered["interpretation"] = {"kind": "occurrence", "name": "service_restoration", "modality": "observed",
                                   "occurrence_state": "closed", "groupable": True}
    restored = scope.report(recovered)
    assert restored.action == "update" and restored.restores_supply
    assert restored.subjects == ("circuit:north", "station:north")
    assert restored.occurred_at == datetime(2027, 1, 19, 17, 52, tzinfo=UTC)
    proposed = row(kempen["18u46"])
    proposed["interpretation"] = recovered["interpretation"]
    assert scope.report(proposed) is None
    closure = scope.report(closed)
    assert closure.action == "close"
    assert closure.available_at == datetime(2027, 1, 19, 18, 10, tzinfo=UTC)
    assert closure.evidence.locator == "'Kempen 150.157-158'!16:16"
    assert scope.report({**closed, "sha256": "unregistered"}) is None


def test_original_workbook_action_completion_is_visible_at_report_time():
    scope = sources()
    filename = DEFAULT_ROOT / scope.policy["workbook"]["path"]
    raw = filename.read_bytes()
    rows = []
    classifications = {2: "crisis_action", 19: "incident_action", 24: "incident_action", 26: "incident_action"}
    for record in parse_dataset_source(DEFAULT_ROOT, filename, "logging", raw):
        if record.conversation != "ACTIES" or record.metadata.get("row") not in classifications:
            continue
        rows.append({
            "channel": "logging", "path": filename.relative_to(DEFAULT_ROOT).as_posix(),
            "sha256": sha256(raw).hexdigest(), "record_id": record.locator, "body": record.body,
            "locator": record.locator, "metadata": record.metadata,
            "interpretation": {
                "kind": "work", "modality": "asserted", "name": classifications[record.metadata["row"]],
                "citation": {"record_id": record.locator, "quote": record.body},
            },
        })

    trigger = scope.report(report_row("220.142 déclenché, réenclenchement échoué.", "220.142"))
    incidents, _ = replay(S1, [trigger], scope.authorize)
    incident_key = "incident", incidents[0].id

    def at(hour, minute):
        return actions_at(rows, incidents, scope, datetime(2027, 1, 19, hour - 1, minute, tzinfo=UTC))

    assert at(17, 41)["unassigned", None] == []
    unassigned, = at(17, 46)["unassigned", None]
    stamp, = unassigned["status_history"]
    assert (stamp["at"], stamp["available_at"]) == ("2027-01-19T16:41:00Z", "2027-01-19T16:46:00Z")
    pending, = at(19, 40)[incident_key]
    closed, = at(19, 41)[incident_key]
    assert pending["id"] == closed["id"] and pending["reported_status"] == "open"
    assert closed["closed_at"] == "2027-01-19T18:40:00Z"
    assert [row["locator"] for row in closed["sources"]] == ["'ACTIES'!24:24", "'ACTIES'!26:26"]
    crisis, = at(19, 41)["crisis", None]
    assert crisis["owner"] == "CM" and crisis["reported_status"] == "completed"
    assert crisis["closed_at"] is None and not crisis["status_history"]
    assert scope.workbook_action({**rows[0], "sha256": "unregistered"}) is None


def test_original_workbook_action_can_link_without_an_extracted_scope():
    source = sources()
    filename = DEFAULT_ROOT / source.policy["workbook"]["path"]
    raw = filename.read_bytes()
    (record,) = [item for item in parse_dataset_source(DEFAULT_ROOT, filename, "logging", raw)
                 if item.locator == "'ACTIES'!6:6"]
    row = {
        "channel": "logging", "path": filename.relative_to(DEFAULT_ROOT).as_posix(),
        "sha256": sha256(raw).hexdigest(), "record_id": record.locator, "body": record.body,
        "locator": record.locator, "metadata": record.metadata,
        "interpretation": {"kind": "work", "modality": "planned", "name": "send_patrol"},
    }
    trigger = source.report(report_row("220.142 et 220.143 déclenchés.", "220.142 et 220.143"))
    assert source.action_assets(source.workbook_action(row).title) == {"circuit:a", "circuit:b"}
    incidents, _ = replay(S1, [trigger], source.authorize)
    incident, = incidents
    before = datetime(2027, 1, 19, 14, 19, tzinfo=UTC)
    at = datetime(2027, 1, 19, 14, 20, tzinfo=UTC)
    assert not actions_at([row], incidents, source, before)
    linked, = actions_at([row], incidents, source, at)["incident", incident.id]
    assert linked["owner"] == "CC-Sud" and linked["reported_status"] == "in_progress"
    assert linked["sources"][0]["locator"] == record.locator

    other = replace(incident, id="other-incident")
    ambiguous, = actions_at([row], [incident, other], source, at)["unassigned", None]
    assert ambiguous["id"] == linked["id"]
    withheld, = actions_at([row], [replace(incident, trigger=replace(trigger, available_at=at + timedelta(minutes=1)))],
                           source, at)["unassigned", None]
    assert withheld["id"] == linked["id"]

    row["interpretation"] = {"kind": "work", "modality": "asserted", "name": "unassigned_action",
                             "citation": {"record_id": record.locator, "quote": record.body}}
    unassigned, = actions_at([row], incidents, source, at)["unassigned", None]
    assert unassigned["id"] == linked["id"]


def test_original_workbook_switching_recovery_and_confirmed_circuit_fact():
    source = sources()
    workbook = source.policy["workbook"]
    filename = DEFAULT_ROOT / workbook["path"]
    raw = filename.read_bytes()
    records = parse_dataset_source(DEFAULT_ROOT, filename, "logging", raw)
    rows = {(record.conversation, record.source_time_text): {
        "channel": "logging", "path": workbook["path"], "sha256": sha256(raw).hexdigest(),
        "record_id": record.locator, "body": record.body, "metadata": record.metadata,
        "source_time_text": record.source_time_text, "locator": record.locator, "interpretation": {},
    } for record in records}
    restricted = rows["SUD Bastogne 220 kV", "15h25"]
    restricted["interpretation"] = {"kind": "occurrence", "name": "equipment_malfunction",
                                     "modality": "observed", "occurrence_state": "open", "groupable": True}
    available = rows["SUD Bastogne 220 kV", "18h20"]
    reports = [source.report(restricted), source.report(available)]
    assert reports[0].kind == "restriction"
    assert reports[1].kind == "restriction_lifted"
    (incident,), _ = replay(S1, reports, source.authorize)
    assert incident.closure is None
    markers = display_fields(incident, source.references.attributes)["phase_markers"]
    assert markers[-1]["text"] == "Switching available again at Bastogne 220 kV."
    for row, expected in ((restricted, "restricted"), (available, "in_service")):
        (status, value), = source.workbook_operating_states(row)
        assert (status.asset_id, value) == ("station:bastogne", expected)

    blocked = {**available, "body": available["body"].replace("manoeuvres possibles", "manoeuvres pas possibles")}
    assert source.report(blocked) is None

    outage = rows["SUD 220.135 La Roche", "15h42"]
    outage["interpretation"] = {"kind": "property", "name": "operating_status", "value": "out_of_service",
                                 "subject": "220.135 Bastogne-La Roche", "modality": "asserted"}
    assert source.report(outage) is None
    (status, value), = source.workbook_operating_states(outage)
    assert (status.asset_id, value, status.at) == (
        "circuit:la-roche", "out_of_service", datetime(2027, 1, 19, 14, 42, tzinfo=UTC),
    )


def test_original_workbook_grounding_updates_the_active_outage():
    source = sources()
    workbook = source.policy["workbook"]
    filename = DEFAULT_ROOT / workbook["path"]
    raw = filename.read_bytes()
    rows = {
        record.source_time_text: {
            "channel": "logging", "path": workbook["path"], "sha256": sha256(raw).hexdigest(),
            "record_id": record.locator, "body": record.body, "metadata": record.metadata,
            "source_time_text": record.source_time_text, "locator": record.locator,
            "interpretation": {},
        }
        for record in parse_dataset_source(DEFAULT_ROOT, filename, "logging", raw)
        if record.conversation == "380-141 Nevele"
    }
    trip = rows["15u50"]
    trip["interpretation"] = {"kind": "occurrence", "name": "protection_trip_failed_reclose",
                             "modality": "observed", "occurrence_state": "open", "groupable": True}
    grounding = rows["16u57"]
    status = source.workbook_earthing(grounding)
    assert status.asset_id == "circuit:nevele"
    assert status.at == datetime(2027, 1, 19, 15, 57, tzinfo=UTC)
    assert grounding["body"][status.start:status.end] == "380.141 geaard aan beide uiteinden"
    assert source.workbook_earthing(rows["16u10"]) is None
    assert source.workbook_earthing(rows["16u35"]) is None
    assert source.workbook_earthing({**grounding, "sha256": "unregistered"}) is None
    (incident,), _ = replay(S1, [source.report(trip), source.report(grounding)], source.authorize)
    assert incident.closure is None
    markers = display_fields(incident, source.references.attributes)["phase_markers"]
    assert [(p["at"], p["state"]) for p in markers] == [
        ("2027-01-19T14:50:00Z", "out"), ("2027-01-19T15:57:00Z", "out"),
    ]
    assert markers[-1]["text"] == "Circuit 380.141 earthed at both ends."
