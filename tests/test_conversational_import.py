from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from shutil import copyfile
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from alembic import command
from alembic.config import Config
from openpyxl import Workbook
from pypdf import PdfWriter
from sqlalchemy import text

from backend import import_conversations
from backend.app import import_model, main
from backend.app.import_interpretation import available
from backend.app.import_sources import parse_source
from backend.import_dataset import DATASET_ID, SCENARIOS, parse_dataset_source

DATA = Path(__file__).resolve().parents[1] / "data" / "1_dataset_for_teams"
S1, S2, S3 = SCENARIOS
AUTH = {"Authorization": "Bearer qa-import"}
CHAT = "whatsapp/WhatsApp Chat - CC Sud terrain.txt"
OTHER_ZONE = ZoneInfo("Europe/Paris")


def _sample(scenario, relative):
    p = DATA / SCENARIOS[scenario] / relative
    return parse_dataset_source(DATA, p, p.parent.name, p.read_bytes())


def _run(client, model, root, scenarios=(S1,)):
    def api(method, path, **kwargs):
        response = client.request(method, path, headers=AUTH, **kwargs)
        assert response.is_success, response.text
        return response.json()

    return import_conversations.run_import(api, model, root, DATASET_ID, list(scenarios), "grid-v1")


def _query(sql, **params):
    with main.database().connect() as conn:
        return conn.execute(text(sql), params).mappings().all()


@pytest.fixture
def dataset(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text()
    assert client.post("/api/configurations", json={"yaml": profile}).status_code == 200
    refs = [
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.142"]},
        {"id": "station:b1", "type": "station", "aliases": ["Bastogne"]},
        {"id": "station:b2", "type": "station", "aliases": ["Bastogne"]},
        {"id": "contact:amelie@example.test", "type": "contact", "aliases": ["Amélie Masson"], "rosters": {S1: {}}},
    ]
    assert client.post("/api/reference-records", json={"config_version": "grid-v1", "records": refs}).status_code == 200
    path = tmp_path / SCENARIOS[S1] / CHAT
    path.parent.mkdir(parents=True)
    path.write_bytes((DATA / SCENARIOS[S1] / CHAT).read_bytes())
    return path


def _claim(body, **fields):
    return {"kind": "property", "modality": "asserted", "name": "operating_status", "value": "in_service",
            "subject": "220.142", "evidence": body, "time_text": None, **fields}


def test_source_evidence_protects_extraction_and_rejects_future_context(client, dataset):
    registration = {
        "run_id": str(uuid4()), "dataset_id": DATASET_ID, "scenario_ids": [S1],
        "config_version": "grid-v1", "model_version": "protected-qa", "scenario_id": S1,
        "path": dataset.relative_to(dataset.parents[2]).as_posix(), "channel": "whatsapp",
        "sha256": "a" * 64, "error": None,
        "records": [
            {"locator": "L1", "conversation": "Operations", "body": "Circuit status pending.",
             "source_time": "2027-01-19T13:30:00Z", "source_time_text": "19/01/2027, 14:30", "metadata": {}},
            {"locator": "L2", "conversation": "Operations", "body": "Circuit restored.",
             "source_time": "2027-01-19T13:31:00Z", "source_time_text": "19/01/2027, 14:31", "metadata": {}},
        ],
    }
    assert client.post("/api/source-evidence", json=registration).status_code == 401
    for path in ("/tmp/report.txt", "../report.txt"):
        assert client.post("/api/source-evidence", headers=AUTH, json={**registration, "path": path}).is_client_error
    registered = client.post("/api/source-evidence", headers=AUTH, json=registration).raise_for_status().json()
    record_id, future_id = registered["record_ids"]
    assert registered["projection_id"]
    route = f"/api/source-evidence/{record_id}/extraction"
    params = {"run_id": registration["run_id"]}
    assert client.get(route, params=params).status_code == 401
    prepared = client.get(route, headers=AUTH, params=params).raise_for_status().json()
    assert client.get(route, headers=AUTH, params={**params, "context_ids": [future_id]}).is_client_error
    extraction = {"source_extraction": {"run_id": registration["run_id"], "record_id": record_id,
                  "context_ids": [], "output": "[]", "error": None,
                  "max_charge_usd": "0.01", "charged_usd": "0"}}
    extraction["source_extraction"]["interpretation_key"] = prepared["interpretation_key"]
    assert client.post("/api/claims", json=extraction).status_code == 401
    extraction["source_extraction"]["context_ids"] = [future_id]
    rejected = client.post("/api/claims", headers=AUTH, json=extraction)
    assert rejected.status_code == 422 and "strictly earlier" in rejected.json()["detail"]
    assert not _query("SELECT id FROM import_extractions")

    ordinary = client.post("/api/claims", json={
        "scenario_id": S1, "config_version": "grid-v1", "subject_ref": "220.142",
        "property": "operating_status", "value": "in_service",
        "observed_at": "2027-01-19T13:31:00Z", "source_id": "amelie@example.test",
    })
    assert ordinary.raise_for_status().json()["claim"]["value"] == "in_service"


def test_conversational_api_persists_citations_versions_and_chronology(client, dataset, capsys):
    seen = []

    class Model:
        version = "qa"

        def estimate(self, messages):
            return Decimal(".01")

        def complete(self, messages):
            request = json.loads(messages[1]["content"])
            seen.append(request)
            body = request["current"]["body"]
            if body.startswith("C'est le TP"):
                prior = next(r for r in request["preceding"] if r["body"].startswith("Herstal-Zoning"))
                assert all("tous les départs repris" not in r["body"] for r in request["preceding"])
                candidates = [
                    {"kind": "occurrence", "modality": "asserted", "name": "equipment_failure", "subject": "Herstal-Zoning",
                     "evidence": body, "context": [{"record_id": prior["record_id"], "quote": "Herstal-Zoning"}]},
                    _claim("invented evidence"),
                ]
            elif body.startswith("220.142 en service!"):
                candidates = [_claim(body)]
            elif body.startswith("Arrivé Bastogne"):
                candidates = [_claim(body, subject="Bastogne", value="restricted")]
            elif "Canons à chaleur demandés" in body:
                candidates = [{"kind": "work", "modality": "planned", "name": "deicing", "evidence": body,
                               "work_state": "requested"}]
            elif "Camion de Namur" in body:
                return "not a JSON array", Decimal(".001")
            elif body.startswith("220.142 out of service since"):
                candidates = [_claim(body, value="out_of_service", time_text="18:48")]
            elif body.startswith("220.142 restricted tomorrow"):
                # Even a mislabelled model candidate cannot hide the question
                # and schedule in the same source line by cropping them out.
                candidates = [_claim("220.142 restricted", value="restricted")]
            else:
                candidates = []
            return json.dumps(candidates), Decimal(".001")

    model = Model()
    root = dataset.parents[2]
    run = _run(client, model, root)
    assert run["status"] == "incomplete" and run["error"] is None
    assert run["unavailable_count"] == 1
    assert "unavailable photo 'sectionneur_220_givre.jpg'" in capsys.readouterr().err
    stored_run, = _query("SELECT status, started_at FROM import_runs WHERE id = :id", id=run["run_id"])
    assert stored_run["status"] == "client"
    source, = _query("""
        SELECT unavailable, record_count FROM import_run_sources
        WHERE run_id = :run AND path = :path
    """, run=run["run_id"], path=dataset.relative_to(root).as_posix())
    assert source["unavailable"][0]["payload"]["reference"] == "sectionneur_220_givre.jpg"
    assert source["record_count"] == 21
    interpretations = [r["interpretation"] for r in _query("SELECT interpretation FROM import_candidates WHERE rejection IS NULL")]
    failure = next(c for c in interpretations if c["name"] == "equipment_failure")
    assert failure["context"][0]["locator"] == "L10"
    assert failure["citation"]["locator"] == "L14"
    ambiguous = next(c for c in interpretations if c["subject"] == "Bastogne")
    assert ambiguous["candidate_ids"] == ["station:b1", "station:b2"] and not ambiguous["projectable"]
    work = next(c for c in interpretations if c["kind"] == "work")
    assert work["modality"] == "planned" and work["work_target"] is None
    assert _query("SELECT rejection FROM import_candidates WHERE rejection IS NOT NULL")[0]["rejection"].startswith("evidence quote")
    malformed, = _query("SELECT status, error FROM import_extractions WHERE invalid_output IS NOT NULL")
    assert malformed["status"] == "failed" and "invalid extraction output" in malformed["error"]
    assert _query("SELECT source_id FROM claims") == [{"source_id": "amelie@example.test"}]

    def get_fact(valid, known, scenario=S1):
        r = client.get("/api/facts/circuit:test.operating_status", params={"scenario_id": scenario,
                       "projection_id": run["projection_id"], "valid_at": valid, "known_at": known})
        assert r.status_code == 200, r.text
        return r.json()

    known = datetime.now(UTC).isoformat()
    available = "2027-01-19T17:49:00Z"
    before = "2027-01-19T17:48:59Z"
    assert get_fact(before, known)["fact"] is None
    assert get_fact(available, known)["fact"]["value"] == "in_service"
    assert get_fact(available, stored_run["started_at"].isoformat())["fact"] is None
    assert get_fact(available, known, S2)["fact"] is None
    first_count = len(seen)
    repeat = _run(client, model, root)
    assert repeat["projection_id"] == run["projection_id"]
    assert len(seen) == first_count + 1  # malformed response can retry, never accepted interpretations
    assert _query("SELECT count(*) AS n FROM import_records")[0]["n"] == 21
    assert _query("SELECT count(*) AS n FROM fact_versions")[0]["n"] == 1
    assert _query("SELECT count(*) AS n FROM ontology_tasks")[0]["n"] == 0

    with dataset.open("a", encoding="utf-8") as file:
        file.write("\n19/01/2027, 21:00 - Amélie Masson: 220.142 out of service since 18:48.\n")
        file.write("19/01/2027, 21:01 - Amélie Masson: 220.142 restricted tomorrow?\n")
    latest = _run(client, model, root)
    assert latest["projection_id"] == run["projection_id"]
    latest_known = datetime.now(UTC).isoformat()
    assert _query("SELECT count(DISTINCT sha256) AS n FROM import_records")[0]["n"] == 2
    assert not any(c["value"] == "out_of_service" for c in get_fact(available, latest_known)["evidence"])
    after = get_fact("2027-01-19T20:00:00Z", latest_known)["evidence"]
    late = next(c for c in after if c["value"] == "out_of_service")
    assert late["observed_at"] == "2027-01-19T17:48:00Z"
    assert not any(c["value"] == "restricted"
                   for c in get_fact("2027-01-19T20:02:00Z", latest_known)["evidence"])
    assert len(get_fact(available, known)["evidence"]) == 1


def test_representative_files_from_all_scenarios_reach_postgres(client, dataset):
    root = dataset.parents[2]
    samples = [
        (S1, "teams/CCC.json"),
        (S2, "calls/0753_call_Fire_rescue_to_CCNO.txt"),
        (S2, "transcripts/0800_transcript_Main_crisis_room.txt"),
        (S2, "email/0932_EXERCISE_Press_release_09_30_restoration.eml"),
        (S3, "jabber/SYN_S3_CCP_CCI.txt"),
    ]
    for scenario, relative in samples:
        path = Path(SCENARIOS[scenario]) / relative
        destination = root / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes((DATA / path).read_bytes())
    malformed = root / SCENARIOS[S2] / "calls/0000_unreadable.txt"
    malformed.write_bytes(b"\xff")

    class Model:
        version = "format-qa"

        def estimate(self, messages):
            return Decimal(".001")

        def complete(self, messages):
            body = json.loads(messages[1]["content"])["current"]["body"]
            if "OVD: ter plaatse Pepingen" in body:
                claim = {"kind": "occurrence", "name": "safety_confirmation", "modality": "asserted",
                         "evidence": "Antwoord: ja, volledige post spanningsloos sinds 07u42.",
                         "time_text": "07u42"}
                return json.dumps([claim]), Decimal("0")
            return "[]", Decimal("0")

    run = _run(client, Model(), root, (S1, S2, S3))
    assert run["status"] == "incomplete" and run["error"] is None
    broken, = _query("""
        SELECT status, errors FROM import_run_sources WHERE run_id = :run AND path = :path
    """, run=run["run_id"], path=malformed.relative_to(root).as_posix())
    assert broken["status"] == "failed" and broken["errors"][0]["stage"] == "parse"
    rows = _query("""
        SELECT DISTINCT r.scenario_id, r.channel FROM import_records r
        JOIN import_extractions e ON e.record_id = r.id WHERE e.status = 'accepted'
    """)
    assert {(r["scenario_id"], r["channel"]) for r in rows} == {
        (S1, "teams"), (S1, "whatsapp"), (S2, "calls"), (S2, "transcripts"), (S2, "email"), (S3, "jabber")}
    call = _query("""
        SELECT r.metadata, c.interpretation FROM import_candidates c
        JOIN import_extractions e ON e.id = c.extraction_id JOIN import_records r ON r.id = e.record_id
    """)[0]
    assert call["metadata"]["attribution"]["logger"] == "Kim Vermeiren"
    assert call["interpretation"]["attribution"]["status"] == "unresolved"
    assert call["interpretation"]["event_at"] == "2027-02-11T06:42:00Z"


def test_document_import_preserves_structure_clocks_and_file_outcomes(client, dataset):
    root = dataset.parents[2]
    scenario = root / SCENARIOS[S1]
    original = DATA / SCENARIOS[S1]
    copied = {
        "calls": "1408_call_KMI_to_CCP.txt",
        "email": "1418_EXERCISE_Request_for_emergency_import_ma.eml",
        "transcripts": "1400_transcript_Main_crisis_room.txt",
        "teams": "CCC.json",
        "logging": "Crisis_Logging_SYN-2027-S1.xlsx",
        "eecomm": "EECOMM_SYN-2027-S1_v02_1500.pdf",
        "forms": "1656_Notification_form_NCCN_Elia_16.docx",
        "notes": "1650_Handgeschreven_notitie_whitebo.txt",
        "social": "sms_broadcast_log.csv",
    }

    def copy(relative):
        destination = scenario / relative
        destination.parent.mkdir(exist_ok=True)
        copyfile(original / relative, destination)
        return destination

    for channel, filename in copied.items():
        copy(f"{channel}/{filename}")
    snapshot = copy("notes/2020_Synoptic_post_its_export_CCP_w.txt")
    # Same conversation, with a precise header between the conflicting clocks.
    later_note = snapshot.parent / "followup" / snapshot.name
    later_note.parent.mkdir()
    later_note.write_text("Dispatch note — 2027-01-19 20:25 — QA\nChecking current status.\n")
    copy("press/1900_draft_Temp_te_Aurel_point_de_situati.docx")
    copy("press/1655_news_De_Dagelijkse_Stroom.html")
    copy("roster_crisis_contacts.csv")
    copy("README.md")
    (root / ".DS_Store").write_bytes(b"not evidence")
    (scenario / "social" / "monitor.csv").write_text(
        "timestamp,platform,account,lang,text,label\n"
        "2027-01-19T13:20:00+01:00,LocalWire,QA,en,220.142 restored.,test\n"
    )
    repeat_snapshot = scenario / "eecomm" / "renamed-copy.pdf"
    copyfile(scenario / "eecomm" / copied["eecomm"], repeat_snapshot)
    mixed_pdf = scenario / "eecomm" / "mixed.pdf"
    with PdfWriter() as writer:
        writer.append(scenario / "eecomm" / copied["eecomm"])
        writer.add_blank_page(width=100, height=100)
        writer.write(mixed_pdf)
    unknown = scenario / "forms" / "unsupported.rtf"
    unknown.write_text("Do not treat as evidence.")
    broken = scenario / "logging" / "broken.xlsx"
    broken.write_bytes(b"not a workbook")
    quotes = {
        "workbook_log": "canons à chaleur toujours attendus",
        "word_form": "multiple grid incidents due to storm (wind + freezing rain)",
        "draft_press": "La liaison à haute tension Arlon-Bastogne reste hors service suite au givre.",
        "html_press": "Een auto werd geraakt en vatte vuur.",
        "note": "aarding 16u57?? wie belt brandweer??",
        "sms": "Switching agents to critical substations per emergency plan list.",
    }
    calls = []

    class Model:
        version = "document-qa"

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            request = json.loads(messages[1]["content"])
            current = request["current"]
            calls.append(current["record_id"])
            body = current["body"]
            candidate = None
            if "Checking current status." in body:
                assert request["preceding"] == []
            if "E40 1 lane 20:40" in body:
                assert current["source_time"] is None
                candidate = {"kind": "occurrence", "name": "traffic_update", "modality": "asserted",
                             "evidence": "E40 1 lane 20:40", "time_text": "20:40"}
            for name, quote in quotes.items():
                if quote in body:
                    candidate = {"kind": "occurrence", "name": name, "modality": "asserted", "evidence": quote}
                    break
            if "220.142 tripped and reclosed 14:39" in body:
                return json.dumps([
                    {**_claim("220.142 tripped and reclosed 14:39"), "time_text": "14:39"},
                    _claim("220.142 tripped and reclosed 14:39"),
                ]), Decimal(0)
            if body == "220.142 restored.":
                candidate = _claim(body)
            return json.dumps([candidate] if candidate else []), Decimal(0)

    model = Model()
    run = _run(client, model, root)
    assert run["status"] == "incomplete" and run["unavailable_count"] == 1
    counts = run["source_counts"]
    assert (counts["excluded"], counts["reference"], counts["failed"], counts["unsupported"],
            counts["partial"], counts["unprocessed"]) == (2, 1, 1, 1, 1, 0)
    sources = _query("SELECT path, sha256, status, errors, record_count FROM import_run_sources WHERE run_id = :run",
                     run=run["run_id"])
    assert len(sources) == sum(counts.values())
    by_name = {Path(row["path"]).name: row for row in sources}
    for file in ("README.md", ".DS_Store", "roster_crisis_contacts.csv", "unsupported.rtf"):
        assert by_name[file]["record_count"] == 0 and by_name[file]["sha256"]
    partial = by_name["mixed.pdf"]
    assert partial["status"] == "partial" and partial["record_count"] == 2
    assert partial["errors"][0]["locator"] == "page:2"

    candidates = _query("""
        SELECT r.id, r.path, r.sha256, r.metadata, r.source_time, r.source_time_text, c.interpretation, c.claim_id
        FROM import_records r JOIN import_extractions e ON e.record_id = r.id
        JOIN import_candidates c ON c.extraction_id = e.id WHERE c.rejection IS NULL
    """)
    occurrences = {row["interpretation"]["name"]: row for row in candidates if not row["claim_id"]}
    assert quotes.keys() <= occurrences.keys()
    workbook_row = occurrences["workbook_log"]
    assert workbook_row["interpretation"]["citation"]["locator"].endswith("!D11")
    assert workbook_row["metadata"]["row_hidden"]
    assert occurrences["word_form"]["interpretation"]["citation"]["locator"].startswith("word/document.xml#tbl")
    assert occurrences["draft_press"]["metadata"]["draft"]
    assert occurrences["note"]["interpretation"]["citation"]["locator"] == "L4"
    sms = occurrences["sms"]["interpretation"]
    assert (sms["event_at"], sms["time_basis"]) == (None, "unknown")
    assert occurrences["html_press"]["interpretation"]["citation"]["locator"] == "paragraph:5"
    note = occurrences["traffic_update"]
    assert note["source_time_text"] == "2027-01-19 20:20"
    assert note["source_time"] == datetime(2027, 1, 19, 19, 20, tzinfo=UTC)
    assert note["metadata"]["time_uncertainty"] == "source_event_clock_conflict"
    assert note["metadata"]["later_clocks"] == [
        {"locator": "L5", "text": "20:40"}, {"locator": "L8", "text": "20:30"},
    ]
    assert note["interpretation"]["citation"]["locator"] == "L5"
    assert note["interpretation"]["time_text"] == "20:40"
    assert note["interpretation"]["source_available_at"] is None
    later, = _query("SELECT id FROM import_records WHERE path = :path", path=later_note.relative_to(root).as_posix())
    rejected = client.get(f"/api/source-evidence/{later['id']}/extraction", headers=AUTH,
                          params={"run_id": run["run_id"], "context_ids": [note["id"]]})
    assert rejected.status_code == 422 and "strictly earlier" in rejected.json()["detail"]
    snapshots = [row for row in candidates if row["path"].split("/")[-2] == "eecomm"]
    assert len({row["path"] for row in snapshots}) == 3
    assert all(row["sha256"] and row["interpretation"]["origin"] == {"type": "unknown"} and not row["claim_id"]
               for row in snapshots)
    assert all(row["interpretation"]["citation"]["locator"] == "page:1"
               and row["interpretation"]["source_available_at"] == "2027-01-19T14:00:00Z" for row in snapshots)
    assert {(row["interpretation"]["event_at"], row["interpretation"]["time_basis"]) for row in snapshots} == {
        ("2027-01-19T13:39:00Z", "inferred_date"), (None, "unknown"),
    }
    fact, = [row for row in candidates if row["claim_id"]]
    assert fact["interpretation"]["citation"]["quote"] == "220.142 restored."
    assert fact["interpretation"]["citation"]["locator"] == "row:2"
    assert fact["interpretation"]["event_at"] == "2027-01-19T12:20:00Z"
    assert fact["interpretation"]["time_basis"] == "inferred_source"
    assert fact["interpretation"]["source_available_at"] == "2027-01-19T12:20:00Z"
    before = len(calls)
    for path in (broken, unknown, mixed_pdf):
        path.unlink()
    rerun = _run(client, model, root)
    assert rerun["status"] == "complete" and rerun["projection_id"] == run["projection_id"]
    assert len(calls) == before
    assert _query("SELECT count(*) AS n FROM claims") == [{"n": 1}]
    versions, = _query("SELECT count(*) AS n FROM fact_versions")
    assert versions["n"] == 1


def test_renamed_workbook_preserves_hidden_row_and_cell_coordinates(tmp_path):
    path = tmp_path / SCENARIOS[S1] / "logging/shift-log.xlsx"
    path.parent.mkdir(parents=True)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "West crew's log"
    sheet.sheet_properties.tabColor = "00CC00"
    sheet["B4"] = "Runner awaiting permission"
    sheet.row_dimensions[4].hidden = True
    workbook.save(path)

    record, = parse_dataset_source(tmp_path, path, "logging", path.read_bytes())
    assert record.locator == "'West crew''s log'!4:4"
    assert record.metadata["row_hidden"] and record.source_time is None
    segment, = record.metadata["segments"]
    assert segment["locator"] == "'West crew''s log'!B4"
    assert record.body[segment["start"]:segment["end"]] == "Runner awaiting permission"


@pytest.mark.parametrize("header", ["From", "To", "Cc"])
def test_malformed_email_records_failure_and_imports_next_email(client, dataset, header):
    root = dataset.parents[2]
    directory = root / SCENARIOS[S1] / "email"
    directory.mkdir()
    broken_path = directory / "000-bad.eml"
    broken_path.write_bytes(f'{header}: "\r\n\r\nBody\r\n'.encode("ascii"))
    valid_path = directory / "001-good.eml"
    valid_path.write_bytes(b"From: QA <qa@example.test>\r\n\r\nThe north tie is isolated.\r\n")

    class Model:
        version = "email-qa"

        def estimate(self, messages):
            return Decimal(".001")

        def complete(self, messages):
            return "[]", Decimal("0")

    result = _run(client, Model(), root)
    assert result["status"] == "incomplete"
    broken, = _query("""
        SELECT status, sha256, errors FROM import_run_sources WHERE run_id = :run AND path = :path
    """, run=result["run_id"], path=broken_path.relative_to(root).as_posix())
    assert broken["status"] == "failed" and broken["sha256"]
    assert broken["errors"] == [{"stage": "parse", "reason": f"Email has a malformed {header} header"}]
    accepted, = _query("""
        SELECT e.status, r.body FROM import_extractions e JOIN import_records r ON e.record_id = r.id
        WHERE e.run_id = :run AND r.path = :path
    """, run=result["run_id"], path=valid_path.relative_to(root).as_posix())
    assert accepted["status"] == "accepted" and accepted["body"].strip() == "The north tie is isolated."


@pytest.mark.parametrize(("bound", "charge", "error", "spent", "unconfirmed", "dispatches"), [
    pytest.param(Decimal(".6"), Decimal(".55"), "budget_stop", ".55", "0", 1, id="known-cost"),
    pytest.param(Decimal(".6"), None, "budget_stop", "0", ".6", 1, id="unknown-cost"),
    pytest.param(Decimal("NaN"), None, "unbounded_route", "0", "0", 0, id="unbounded-route"),
    pytest.param(Decimal(".6"), Decimal(".65"), "charge_outside_bound", ".65", "0", 1, id="outside-bound"),
])
def test_budget_stops_dispatch(client, dataset, bound, charge, error, spent, unconfirmed, dispatches):
    calls = []

    class Model:
        version = "budget"

        def estimate(self, messages):
            return bound

        def complete(self, messages):
            calls.append(messages)
            if charge is None:
                raise ValueError("provider charge unknown")
            return "[]", charge

    run = _run(client, Model(), dataset.parents[2])
    assert run["status"] == "incomplete" and run["error"] == error
    assert len(calls) == dispatches
    assert Decimal(run["unconfirmed_usd"]) == Decimal(unconfirmed)
    assert Decimal(run["spent_usd"]) == Decimal(spent)
    assert _query("SELECT count(*) AS n FROM import_records")[0]["n"] == 21


def test_upgrade_keeps_legacy_source_and_settles_abandoned_job(client, dataset):
    migrations = Config("alembic.ini")
    command.downgrade(migrations, "0005_conversational_import")
    run_id = str(uuid4())
    with main.database().begin() as conn:
        conn.execute(text("""
            INSERT INTO import_runs (id, dataset_id, scenario_ids, config_version, extractor_version,
                                     status, started_at, reserved_usd)
            VALUES (:run, 'elia-exercise', '["SYN-2027-S1"]', 'grid-v1', 'legacy', 'running', now(), .25)
        """), {"run": run_id})
        conn.execute(text("""
            INSERT INTO import_records (id, first_run_id, dataset_id, scenario_id, path, sha256, channel,
                                        locator, conversation, body, metadata, imported_at)
            VALUES ('legacy-record', :run, 'elia-exercise', 'SYN-2027-S1', 'original.txt', 'legacy-digest',
                    'calls', 'L1-L2', 'original', 'Original evidence', '{}', now())
        """), {"run": run_id})
    command.upgrade(migrations, "head")
    row, = _query("""
        SELECT r.body, r.locator, i.status, i.unconfirmed_usd, i.reserved_usd
        FROM import_records r JOIN import_runs i ON r.first_run_id = i.id WHERE i.id = :run
    """, run=run_id)
    assert (row["body"], row["locator"], row["status"]) == ("Original evidence", "L1-L2", "interrupted")
    assert row["unconfirmed_usd"] == Decimal(".25") and row["reserved_usd"] == 0


def test_dataset_reader_preserves_multiline_chat_in_a_new_export(tmp_path):
    path = tmp_path / SCENARIOS[S1] / "whatsapp/WhatsApp Chat - Night shift.txt"
    raw = ("19/01/2027, 21:00 - Kai Rivera: Dispatch confirms the northern line is isolated.\n"
           "Grounding crew is on the way.\n"
           "19/01/2027, 21:01 - Sam Lee: Copy.\n").encode()
    first, second = parse_dataset_source(tmp_path, path, "whatsapp", raw)
    assert first.locator == "L1-L2" and second.locator == "L3"
    assert first.body == "Dispatch confirms the northern line is isolated.\nGrounding crew is on the way."
    assert first.metadata["attribution"]["sender"] == "Kai Rivera"
    assert second.body == "Copy."


@pytest.mark.parametrize("channel", ["calls", "transcripts"])
def test_irregular_notes_keep_header_and_body_as_one_citable_record(channel):
    raw = b"Night shift | Field phone\nUnverified report:\nNorth tie remains isolated.\n"
    record, = parse_source(Path("renamed.txt"), channel, raw, local_zone=OTHER_ZONE)
    assert record.locator == "L1-L3"
    assert record.body == raw.decode()
    assert record.source_time is None and not record.metadata.get("parse_error")


def test_supplied_conversations_retain_channel_evidence():
    teams = _sample(S1, "teams/CCC.json")[0]
    assert teams.locator == "/messages/0" and teams.metadata["message_id"] == "180036540000001"
    assert teams.source_time == datetime.fromisoformat("2027-01-19T13:30:00+00:00")
    call, = _sample(S2, "calls/0753_call_Fire_rescue_to_CCNO.txt")
    assert "Dirk Stevens" in call.metadata["attribution"]["caller"]
    assert call.metadata["attribution"]["logger"].startswith("Kim Vermeiren")
    assert call.metadata["summary_locator"].startswith("L8") and "CALL NOTE" in call.body
    briefing = _sample(S2, "transcripts/0800_transcript_Main_crisis_room.txt")[0]
    assert briefing.source_time is None and briefing.metadata["transcript_time"] is not None
    jabber = _sample(S3, "jabber/SYN_S3_CCP_CCI.txt")[0]
    assert jabber.locator.startswith("L2") and jabber.metadata["attribution"]["sender"]
    anomalous = next(r for r in _sample(S3, "teams/General.json") if r.metadata.get("message_id") == "180355044000017")
    assert anomalous.metadata["time_uncertainty"] == "source_event_clock_conflict"


@pytest.mark.parametrize(("scenario", "path", "kind"), [
    (S1, CHAT, "photo"), (S3, CHAT, "photo"),
    (S1, "email/1658_EXERCISE_Notification_Elia_multiple_grid.eml", "attachment"),
    (S2, "email/0932_EXERCISE_Press_release_09_30_restoration.eml", "inline_translation"),
    (S3, "email/1145_EXERCISE_TLP_AMBER_Elia_incident_report_.eml", "attachment"),
])
def test_audited_payloads_are_reported_unavailable(scenario, path, kind):
    records = _sample(scenario, path)
    metadata = [p for r in records for p in r.metadata.get("unavailable", [])]
    assert len(metadata) == 1 and metadata[0]["kind"] == kind and metadata[0]["reason"]


@pytest.mark.parametrize("message_id", ["180355044000017", "qa-other-id"])
@pytest.mark.parametrize(("clock", "body", "event_clock"), [
    ("11:14", "NCCN and CCB notified 11:18 by phone + mail.", "11:18"),
    ("11:19", "NCCN and CCB notified 11:18 by phone + mail.", None),
    ("11:14", "The response team arrived at 11:16.", "11:16"),
    ("11:14", "NCCN and CCB will be notified at 11:18.", None),
    ("11:14", "Were NCCN and CCB notified at 11:18?", None),
    ("11:14", "Yesterday the response team arrived at 17:00.", None),
    ("11:14", "The response team arrived yesterday at 17:00.", None),
    ("11:14", "The response team arrived at 17:00 yesterday.", None),
    ("11:14", "On 2027-02-24, the response team arrived at 17:00.", None),
    ("11:14", "The response team arrived at 11:18, but repairs will start later.", "11:18"),
    ("11:14", "The response team could be delayed, but it arrived at 11:18.", "11:18"),
    ("11:14", "Yesterday the team arrived at 17:00, but the road reopened today at 11:18.", "11:18"),
    ("11:14", "The response team arrived at 11:18, and repairs will start later.", "11:18"),
    ("11:14", "The response team arrived at 11:18 and repairs will start later.", "11:18"),
    ("11:14", "Repairs will start later and the response team arrived at 11:18.", "11:18"),
    ("11:14", "The response team will be notified and called at 11:18.", None),
    ("11:14", "The response team will be notified and  then called at 11:18.", None),
    ("11:14", "If the response team and the repair crew arrived at 11:18, call dispatch.", None),
])
def test_teams_availability_uses_reported_chronology(message_id, clock, body, event_clock):
    authored = f"2027-02-25T{clock}:00+01:00"
    raw = json.dumps({"messages": [{"id": message_id, "createdDateTime": authored, "body": {"content": body}}]}).encode()
    record, = parse_source(Path("renamed.json"), "teams", raw, local_zone=OTHER_ZONE)
    assert record.source_time_text == authored
    assert record.source_time == datetime.fromisoformat(authored)
    if event_clock:
        assert record.metadata["time_uncertainty"] == "source_event_clock_conflict"
        assert record.metadata["reported_event_time_text"] == event_clock
        assert available(record) is None
    else:
        assert available(record) == record.source_time


def test_email_preserves_body_sections_without_treating_their_labels_as_structure():
    body = "Status notes follow.\n\n[NL]\nHerstel is bezig.\nFR: Le rétablissement est en cours.\n"
    raw = ("From: QA Operator <qa@example.test>\nContent-Type: text/plain; charset=utf-8\n\n" + body).encode()
    record, = parse_source(Path("renamed.eml"), "email", raw, local_zone=OTHER_ZONE)
    assert record.locator == "mime:1"
    assert record.body == body
    assert record.metadata["attribution"]["sender_email"] == "qa@example.test"


def test_openrouter_preflight_rejects_unknown_fee_and_pins_request(monkeypatch):
    model_id = "mistralai/ministral-14b-2512"
    provider = "mistral/zdr"
    model = import_model.OpenRouter("not-a-key", model_id, provider, 100)
    prices = {"prompt": ".000002", "completion": ".000003", "request": ".001", "unknown_fee": "1"}
    requests = []

    def gateway(_key, path, _error, payload=None):
        requests.append((path, payload))
        if path.startswith("models/"):
            return {"data": {"id": model_id, "architecture": {"input_modalities": ["text"], "output_modalities": ["text"]},
                             "endpoints": [{"tag": provider, "model_id": model_id, "context_length": 8000,
                                            "supported_parameters": ["max_tokens"], "pricing": prices}]}}
        return {"model": model_id, "usage": {"cost": Decimal(".002")},
                "choices": [{"finish_reason": "stop", "message": {"content": "[]"}}]}

    monkeypatch.setattr(import_model, "_request", gateway)
    messages = [{"role": "user", "content": "synthetic sample"}]
    with pytest.raises(ValueError, match="cannot bound"):
        model.complete(messages)
    assert [path for path, _ in requests] == [f"models/{model_id}/endpoints"]
    del prices["unknown_fee"]
    assert model.estimate(messages) == Decimal(".0173")
    assert model.complete(messages) == ("[]", Decimal(".002"))
    route = requests[-1][1]
    assert route["max_tokens"] == 100
    assert route["provider"] == {"only": [provider], "allow_fallbacks": False, "require_parameters": True,
                                  "max_price": {"prompt": "2.000000", "completion": "3.000000", "request": "0.001"}}
