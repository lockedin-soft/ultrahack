from __future__ import annotations

import json
from dataclasses import asdict
from datetime import UTC, datetime
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from shutil import copyfile
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from alembic import command
from alembic.config import Config
from openpyxl import Workbook
from pypdf import PdfReader, PdfWriter
from sqlalchemy import text

from backend import grid_dataset, import_conversations
from backend.app import import_evidence, import_model, main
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


def _run(client, model, root, scenarios=(S1,), **options):
    def api(method, path, **kwargs):
        response = client.request(method, path, headers=AUTH, **kwargs)
        assert response.is_success, response.text
        return response.json()

    return import_conversations.run_import(api, model, root, DATASET_ID, list(scenarios), "grid-v1", **options)


def _query(sql, **params):
    with main.database().connect() as conn:
        return conn.execute(text(sql), params).mappings().all()


def _seed_grid_refs(client):
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text()
    assert client.post("/api/configurations", json={"yaml": profile}).status_code == 200
    refs = [
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.142"]},
        {"id": "station:b1", "type": "station", "aliases": ["Bastogne"]},
        {"id": "station:b2", "type": "station", "aliases": ["Bastogne"]},
        {"id": "contact:amelie@example.test", "type": "contact", "aliases": ["Amélie Masson"], "rosters": {S1: {}}},
    ]
    assert client.post("/api/reference-records", json={"config_version": "grid-v1", "records": refs}).status_code == 200


@pytest.fixture
def dataset(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    _seed_grid_refs(client)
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


def test_extraction_rejects_text_outside_json_fence_and_invalid_json_inside(client, dataset):
    registration = {
        "dataset_id": DATASET_ID, "scenario_ids": [S1], "config_version": "grid-v1", "model_version": "fence-qa",
        "scenario_id": S1, "path": dataset.relative_to(dataset.parents[2]).as_posix(), "channel": "whatsapp",
        "sha256": "a" * 64, "error": None,
        "records": [
            {"locator": "L1", "conversation": "Operations", "body": "Circuit status pending.",
             "source_time": "2027-01-19T13:30:00Z", "source_time_text": "19/01/2027, 14:30", "metadata": {}},
        ],
    }
    for output in (
        "Answer:\n```json\n[]\n```",
        "```json\n[]\n```\nDone.",
        "```json\n[]\n```\n```json\n[]\n```",
        "```\n[]\n```",
        '```json\n[{"value":1,"value":2}]\n```',
        "```json\n[NaN]\n```",
        "```json\n[1e999]\n```",
        "```json\n{}\n```",
    ):
        run_id = str(uuid4())
        registered = client.post("/api/source-evidence", headers=AUTH,
                                 json={**registration, "run_id": run_id}).raise_for_status().json()
        record_id, = registered["record_ids"]
        prepared = client.get(f"/api/source-evidence/{record_id}/extraction", headers=AUTH,
                              params={"run_id": run_id}).raise_for_status().json()
        result = client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            "run_id": run_id, "record_id": record_id, "context_ids": [],
            "interpretation_key": prepared["interpretation_key"], "output": output, "error": None,
            "max_charge_usd": "0.01", "charged_usd": "0",
        }}).raise_for_status().json()
        assert result["status"] == "failed", output
        assert "invalid extraction output" in result["error"]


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
                return f"```json\n{json.dumps(candidates)}\n```", Decimal(".001")
            elif body.startswith("220.142 en service!"):
                return f" \n```json\r\n{json.dumps([_claim(body)])}\r\n```\n", Decimal(".001")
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
            current = json.loads(messages[1]["content"])["current"]
            body = current["body"] if "body" in current else "\n".join(slot["text"] for slot in current["lines"])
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
            if current["metadata"].get("snapshot") or current["metadata"].get("draft"):
                assert request["evidence_only"] is True and request["properties"] == {}
            else:
                assert not request.get("evidence_only") and "operating_status" in request["properties"]
            calls.append(current["record_id"])
            body = current["body"] if "body" in current else "\n".join(slot["text"] for slot in current["lines"])
            candidate = None
            if "Checking current status." in body:
                assert request["preceding"] == []
            if "E40 1 lane 20:40" in body:
                assert current["metadata"]["source_time"] is None
                candidate = {"kind": "occurrence", "name": "traffic_update", "modality": "asserted",
                             "evidence": "E40 1 lane 20:40", "time_text": "20:40"}
            for name, quote in quotes.items():
                if quote in body:
                    candidate = {"kind": "occurrence", "name": name, "modality": "asserted", "evidence": quote}
                    if name == "workbook_log":
                        candidate["value"] = "à chaleur"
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
    assert workbook_row["interpretation"]["value"] == "à chaleur"
    value_cite = workbook_row["interpretation"]["value_citation"]
    assert value_cite["quote"] == "à chaleur" and value_cite["locator"].endswith("!D11")
    assert value_cite["start"] == workbook_row["interpretation"]["citation"]["start"] + len("canons ")
    assert value_cite["end"] == value_cite["start"] + len("à chaleur")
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
    assert all(row["sha256"] and row["interpretation"]["origin"]["type"] == "unknown" and not row["claim_id"]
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


@pytest.mark.parametrize(("bound", "charge", "error", "spent", "unconfirmed", "dispatches", "budget"), [
    pytest.param(Decimal(".6"), Decimal(".55"), "budget_stop", ".55", "0", 1, "1", id="known-cost"),
    pytest.param(Decimal(".6"), None, "budget_stop", "0", ".6", 1, "1", id="unknown-cost"),
    pytest.param(Decimal(".6"), None, "budget_stop", "0", "1.2", 2, "1.25", id="configured-budget"),
    pytest.param(Decimal("NaN"), None, "unbounded_route", "0", "0", 0, "1", id="unbounded-route"),
    pytest.param(Decimal(".6"), Decimal(".65"), "charge_outside_bound", ".65", "0", 1, "1", id="outside-bound"),
])
def test_budget_stops_dispatch(client, dataset, bound, charge, error, spent, unconfirmed, dispatches, budget):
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

    run = _run(client, Model(), dataset.parents[2], budget=Decimal(budget))
    assert run["status"] == "incomplete" and run["error"] == error
    assert len(calls) == dispatches
    assert run["record_counts"]["unattempted"] > 0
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


class _DocumentImport:
    """Submit normalized passages using the same two protected writes as the CLI."""

    def __init__(self, client, version):
        self.client = client
        self.run_id = str(uuid4())
        self.version = version

    def add(self, label, clock, body, *, scenario=S1, metadata=None):
        payload = {
            "run_id": self.run_id, "dataset_id": DATASET_ID, "scenario_ids": [S1, S2],
            "config_version": self.version, "model_version": "grouping-qa", "scenario_id": scenario,
            "path": f"{SCENARIOS[scenario]}/documents/{label}.pdf", "channel": "documents",
            "sha256": sha256(body.encode()).hexdigest(), "error": None,
            "records": [{"locator": "page:2/paragraph:3", "conversation": label, "body": body,
                         "source_time": clock, "source_time_text": clock, "metadata": metadata or {}}],
        }
        response = self.client.post("/api/source-evidence", headers=AUTH, json=payload).raise_for_status().json()
        return response["record_ids"][0]

    def extract(self, record, body, **fields):
        response = self.client.get(f"/api/source-evidence/{record}/extraction", headers=AUTH,
                                   params={"run_id": self.run_id}).raise_for_status().json()
        if response["status"] == "pending":
            payload = {"run_id": self.run_id, "record_id": record, "context_ids": [],
                       "interpretation_key": response["interpretation_key"],
                       "output": json.dumps([{"modality": "asserted", "evidence": body, **fields}]),
                       "error": None, "max_charge_usd": "0", "charged_usd": "0"}
            response = self.client.post("/api/claims", headers=AUTH,
                                        json={"source_extraction": payload}).raise_for_status().json()
        assert response["status"] == "accepted", response
        row, = _query("""
            SELECT c.interpretation, c.claim_id FROM import_candidates c
            JOIN import_extractions e ON e.id = c.extraction_id JOIN import_runs u ON u.id = e.run_id
            WHERE e.record_id = :record AND u.config_version = :version
        """, record=record, version=self.version)
        return row["interpretation"], row["claim_id"]

    def report(self, label, clock, body, *, scenario=S1, metadata=None, **fields):
        record = self.add(label, clock, body, scenario=scenario, metadata=metadata)
        result, _ = self.extract(record, body, **fields)
        return result


def _submit_source_records(client, path, scenario, records, *, channel="teams", with_context=True, version="grid-v1",
                           source_digest=None):
    run = str(uuid4())
    registered = client.post("/api/source-evidence", headers=AUTH, json={
        "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [scenario], "config_version": version,
        "model_version": "manual-qa", "scenario_id": scenario, "path": f"{SCENARIOS[scenario]}/{channel}/{path}",
        "channel": channel, "sha256": source_digest or sha256(json.dumps(records).encode()).hexdigest(),
        "error": None, "records": records,
    }).raise_for_status().json()
    ids = registered["record_ids"]

    def submit(index, candidates, *, context_indexes=None):
        indexes = (range(index) if with_context else ()) if context_indexes is None else context_indexes
        record, context = ids[index], [ids[i] for i in indexes]
        prepared = client.get(f"/api/source-evidence/{record}/extraction", headers=AUTH,
                              params={"run_id": run, "context_ids": context}).raise_for_status().json()
        prompt = json.loads(prepared["messages"][1]["content"])
        assert prompt["current"]["locator"] == records[index]["locator"]
        assert [(r["record_id"], r["locator"]) for r in prompt["preceding"]] == [
            (ids[i], records[i]["locator"]) for i in indexes
        ]
        client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            "run_id": run, "record_id": record, "context_ids": context,
            "interpretation_key": prepared["interpretation_key"], "output": json.dumps(candidates), "error": None,
            "max_charge_usd": "0", "charged_usd": "0",
        }}).raise_for_status()
        return _query("""
            SELECT c.interpretation, c.claim_id, c.rejection FROM import_candidates c
            JOIN import_extractions e ON e.id = c.extraction_id
            WHERE e.run_id = :run AND e.record_id = :record ORDER BY c.ordinal
        """, run=run, record=record)

    return registered["projection_id"], ids, submit


def test_asset_work_status_requires_reported_state_and_resolved_assets(client, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    version = "grid-v2"
    profile = (DATA.parent / "ontology" / f"{version}.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    client.post("/api/reference-records", json={"config_version": version, "records": [
        {"id": "circuit:north", "type": "circuit", "aliases": ["North Circuit"]},
        {"id": "circuit:south", "type": "circuit", "aliases": ["South Circuit"]},
    ]}).raise_for_status()
    messages = [
        "North Circuit is out for planned maintenance.",
        "Which circuits in maintenance can return before the evening peak?",
        "North Circuit and South Circuit can return by 16:00.",
        "South Circuit is out of service. Isolation requested.",
        "South Circuit is isolated.",
        "South Circuit isolation released.",
        "North Circuit maintenance completed.",
    ]
    records = [{"locator": f"/messages/{minute}", "conversation": "dispatch", "body": body,
                "source_time": f"2027-01-19T13:{minute:02}:00Z", "source_time_text": None, "metadata": {}}
               for minute, body in enumerate(messages)]
    projection, _, submit = _submit_source_records(client, "Operations.json", S1, records, version=version)

    def property_claim(subject, name, value, **fields):
        return {"kind": "property", "modality": "asserted", "subject": subject, "name": name,
                "value": value, "line": 1, **fields}

    assert submit(0, [property_claim("North Circuit", "maintenance_status", "in_maintenance")])[0].claim_id
    reply = submit(2, [
        property_claim("South Circuit", "maintenance_status", "in_maintenance", time_text="16:00",
                       context=[{"source": 1, "line": 1}]),
        property_claim("South Circuit", "maintenance_status", "maintenance_ended", time_text="16:00"),
        property_claim("North Circuit", "maintenance_status", "in_maintenance"),
    ], context_indexes=[1])
    assert [row.claim_id is not None for row in reply] == [True, False, False]
    assert reply[0].interpretation["event_at"] == "2027-01-19T13:02:00Z"
    assert not submit(3, [property_claim("South Circuit", "isolation_status", "isolated")])[0].claim_id
    assert submit(4, [property_claim("South Circuit", "isolation_status", "isolated")])[0].claim_id
    assert submit(5, [property_claim("South Circuit", "isolation_status", "isolation_released")])[0].claim_id
    assert submit(6, [property_claim("North Circuit", "maintenance_status", "maintenance_ended")])[0].claim_id

    def status_at(clock):
        response = client.get("/api/facts", params={"scenario_id": S1, "projection_id": projection,
            "valid_at": f"2027-01-19T13:{clock}:00Z", "known_at": "2027-01-20T00:00:00Z"}).raise_for_status()
        return {(fact["subject_id"], fact["property"]): fact["value"] for fact in response.json()["facts"]}

    assert status_at("03") == {("circuit:north", "maintenance_status"): "in_maintenance",
                               ("circuit:south", "maintenance_status"): "in_maintenance"}
    assert status_at("04")[("circuit:south", "isolation_status")] == "isolated"
    assert status_at("06")[("circuit:south", "isolation_status")] == "isolation_released"
    assert status_at("06")[("circuit:north", "maintenance_status")] == "maintenance_ended"


def test_asset_work_status_uses_verified_workbook_scope(client, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    version = "grid-v2"
    profile = (DATA.parent / "ontology" / f"{version}.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    client.post("/api/reference-records", json={"config_version": version, "records": [
        {"id": "station:bastogne", "type": "station", "region": "Wallonia"},
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.135"], "from_station_id": "station:bastogne"},
    ]}).raise_for_status()
    filename = "Crisis_Logging_SYN-2027-S1.xlsx"
    raw = (DATA / SCENARIOS[S1] / "logging" / filename).read_bytes()
    row, = [r for r in _sample(S1, f"logging/{filename}") if r.locator == "'SUD 220.135 La Roche'!8:8"]
    assert row.source_time is None
    records = [{"locator": row.locator, "conversation": row.conversation, "body": row.body,
                "source_time": None, "source_time_text": row.source_time_text, "metadata": row.metadata}]
    candidate = {"kind": "property", "modality": "asserted", "subject": "220.135", "name": "isolation_status",
                 "value": "isolated", "line": 1}
    _, _, submit = _submit_source_records(client, filename, S1, records, channel="logging", version=version)
    assert not submit(0, [candidate])[0].claim_id
    projection, _, submit = _submit_source_records(client, filename, S1, records, channel="logging",
        version=version, source_digest=sha256(raw).hexdigest())
    result, = submit(0, [{**candidate, "subject": "CC-Sud"}])
    assert result.claim_id
    assert result.interpretation["event_at"] == "2027-01-19T19:10:00Z"
    params = {"scenario_id": S1, "projection_id": projection, "known_at": "2027-01-20T00:00:00Z"}
    early = client.get("/api/facts", params={**params, "valid_at": "2027-01-19T19:09:00Z"}).raise_for_status().json()
    assert early["facts"] == []
    visible = client.get("/api/facts", params={**params, "valid_at": "2027-01-19T19:11:00Z"}).raise_for_status().json()
    assert [(fact["subject_id"], fact["property"], fact["value"]) for fact in visible["facts"]] == [
        ("circuit:test", "isolation_status", "isolated"),
    ]


def test_dashboard_figures_and_press_follow_original_source_scope_and_time(client, monkeypatch):
    from backend.grid_dataset import _dashboard_scope_records, _reference_inputs, _roster_records

    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    version = "grid-v3"
    profile = (DATA.parent / "ontology" / f"{version}.yaml").read_text()
    configuration = client.post("/api/configurations", json={"yaml": profile}).raise_for_status().json()["configuration"]
    refs = [*_roster_records(_reference_inputs(DATA)), *_dashboard_scope_records(configuration)]
    client.post("/api/reference-records", json={"config_version": version, "records": refs}).raise_for_status()

    def prepare(relative, *locators):
        path = DATA / SCENARIOS[S1] / relative
        original = {record.locator: record for record in _sample(S1, relative)}
        records = []
        for locator in locators:
            record = original[locator]
            records.append({"locator": locator, "conversation": record.conversation, "body": record.body,
                            "source_time": record.source_time.isoformat(), "source_time_text": record.source_time_text,
                            "metadata": record.metadata})
        projection, _, submit = _submit_source_records(client, path.name, S1, records, channel=path.parent.name,
            version=version, source_digest=sha256(path.read_bytes()).hexdigest())
        return projection, submit

    def figure(name, value, subject=f"crisis:{S1}", **fields):
        return {"kind": "property", "name": name, "value": value, "subject": subject,
                "line": 1, "modality": "asserted", **fields}

    projection, submit = prepare("teams/General.json", "/messages/10", "/messages/37", "/messages/46", "/messages/60")
    loss, installed = submit(0, [figure("offshore_lost_mw", 1.9, qualifier="not 2.8 GW"),
                                 figure("offshore_lost_mw", 2.8)])
    assert loss.claim_id and not installed.claim_id
    prepared, activated = submit(1, [figure("load_shedding", "prepared", modality="action_taken"),
                                     figure("load_shedding", "activated")])
    assert prepared.claim_id and not activated.claim_id
    assert submit(2, [figure("imports_mw", 3100, "/messages/46", time_text="17:16")])[0].claim_id
    assert submit(3, [figure("load_shedding", "released")])[0].claim_id

    _, submit = prepare("whatsapp/WhatsApp Chat - DSO liaison.txt", "L3", "L4", "L6")
    assert submit(1, [figure("customers_without_power", 38000, "customers")])[0].claim_id
    assert submit(2, [figure("customers_without_power", 6500, "Herstal-Zoning")])[0].claim_id

    _, submit = prepare("email/1805_EXERCISE_NCCN_situation_update_18_00_ele.eml", "mime:1")
    original = _sample(S1, "email/1805_EXERCISE_NCCN_situation_update_18_00_ele.eml")[0]
    activate_line = next(i for i, line in enumerate(original.body.splitlines(), 1) if "activated load-shedding" in line)
    assert not submit(0, [figure("load_shedding", "activated", line=activate_line)])[0].claim_id

    _, submit = prepare("press/1900_draft_Temp_te_Aurel_point_de_situati.docx", "word/document.xml")
    assert submit(0, {"candidates": [
        {"kind": "communication", "name": "proposed_communication", "modality": "planned", "line": 5},
    ]})[0].interpretation["press_update"]["status"] == "draft"
    _, submit = prepare("press/1930_published_Temp_te_Aurel_point_de_situati.docx", "word/document.xml")
    release, = submit(0, [])
    assert release.interpretation["press_update"]["status"] == "sent"
    assert release.interpretation["extraction_rule"] == "authored-press-envelope-v1"
    _, submit = prepare("email/1502_EXERCISE_Elia_statement_storm_Aurel.eml", "mime:1")
    assert submit(0, [
        {"kind": "communication", "name": "source_report", "modality": "asserted", "line": 1},
    ])[0].interpretation["press_update"]["kind"] == "statement"
    _, submit = prepare("calls/1905_call_Press_to_CCC.txt", "L1-L8")
    assert submit(0, [
        {"kind": "communication", "name": "source_report", "modality": "asserted", "line": 8},
    ])[0].interpretation["press_update"]["kind"] == "answer"

    def snapshot(at, **options):
        return client.get("/api/facts", params={"scenario_id": S1, "projection_id": projection,
            "valid_at": at, "known_at": "2027-01-20T00:00:00Z", **options}).raise_for_status().json()

    replay = snapshot("2027-01-19T17:16:00Z", include_press=True)
    facts = {(fact["property"], fact["scope_label"]): fact for fact in replay["facts"]}
    assert {(key, fact["value"]) for key, fact in facts.items()} == {
        (("offshore_lost_mw", None), 1900), (("imports_mw", None), 3100), (("load_shedding", None), "prepared"),
        (("customers_without_power", "Kempen"), 38000), (("customers_without_power", "Herstal"), 6500),
    }
    assert facts[("customers_without_power", "Kempen")]["approximate"]
    assert [item["kind"] for item in replay["press_updates"]] == ["statement"]
    later = snapshot("2027-01-19T19:30:00Z", include_press=True)
    assert [(item["kind"], item["status"]) for item in later["press_updates"]] == [
        ("release", "sent"), ("answer", "sent"), ("release", "draft"), ("statement", "sent"),
    ]
    assert next(fact for fact in later["facts"] if fact["property"] == "load_shedding")["value"] == "released"
    assert "press_updates" not in snapshot("2027-01-19T19:30:00Z")


def test_scheduled_switching_is_not_a_fact_but_reported_restoration_is(client, dataset):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:brussels", "type": "station", "aliases": ["Brussels-Sud"]},
    ]}).raise_for_status()
    source = _sample(S2, "teams/General.json")
    plan, completed = (next(r for r in source if r.locator == loc) for loc in ("/messages/27", "/messages/36"))
    projection, ids, submit = _submit_source_records(client, "General.json", S2, [
        {"locator": r.locator, "conversation": r.conversation, "body": r.body, "metadata": r.metadata,
         "source_time": r.source_time.isoformat(), "source_time_text": r.source_time_text}
        for r in (plan, completed)
    ])
    registered_at = _query("SELECT MAX(imported_at) AS time FROM import_records WHERE id = ANY(:ids)", ids=ids)[0]["time"]

    def fact(valid):
        return client.get("/api/facts/station:brussels.operating_status", params={
            "scenario_id": S2, "projection_id": projection, "valid_at": valid,
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()["fact"]

    base = {"kind": "property", "subject": "Brussels-Sud", "name": "operating_status", "value": "in_service"}
    planned, = submit(0, [{**base, "modality": "asserted", "line": 1}])
    assert planned["interpretation"]["resolved_subject_id"] == "station:brussels"
    assert planned["claim_id"] is None and fact("2027-02-11T08:39:59Z") is None

    event, report, borrowed, wrong_id, wrong_line, opposite = submit(1, [
        {"kind": "occurrence", "name": "equipment_restoration", "occurrence_state": "invented",
         "subject": "Brussels-Sud", "modality": "asserted", "line": 1, "time_text": "09u40",
         "observations": [{"name": "operating_status", "value": "in_service"}]},
        {**base, "modality": "asserted", "line": 1, "evidence": "Brussels-Sud 150 kV terug onder spanning",
         "time_text": "09u40", "context": [{"record_id": ids[0], "quote": "2e poging 09u40"}]},
        {**base, "modality": "asserted", "evidence": completed.body, "time_text": "09u40",
         "context": [{"record_id": plan.metadata["message_id"], "quote": "2e poging 09u40"}]},
        {**base, "modality": "asserted", "line": 2},
        {**base, "modality": "asserted", "line": 1, "time_text": "09u40", "value": "out_of_service"},
    ])
    assert opposite["claim_id"] is None
    assert opposite["interpretation"]["value"] == "out_of_service"
    assert opposite["interpretation"]["projection_reason"] == "enum_value_not_supported"
    assert event["rejection"] == "unsupported occurrence state"
    assert wrong_line["rejection"] == "source line is outside the cited record"
    assert report["interpretation"]["citation"]["quote"] == completed.body
    assert borrowed["rejection"] == "time_text is not grounded in cited evidence"
    assert wrong_id["rejection"] == "context citation does not refer to an available preceding record"
    assert report["interpretation"]["source_available_at"] == "2027-02-11T08:41:00Z"
    assert report["interpretation"]["event_at"] == "2027-02-11T08:40:00Z"
    assert report["interpretation"]["time_basis"] == "inferred_date"
    assert fact("2027-02-11T08:40:59Z") is None
    assert fact("2027-02-11T08:41:00Z")["value"] == "in_service"


    scope = {"scenario_id": S2, "projection_id": projection, "valid_at": "2027-02-11T08:41:00Z",
             "known_at": datetime.now(UTC).isoformat()}

    def browse(**overrides):
        return client.get("/api/source-evidence", headers=AUTH,
                          params={**scope, **overrides}).raise_for_status().json()

    def listed(**overrides):
        return client.get("/api/facts", params={**scope, **overrides}).raise_for_status().json()["facts"]

    assert client.get("/api/source-evidence", params=scope).status_code == 401
    before_report = "2027-02-11T08:40:59Z"
    plan_record, = browse(valid_at=before_report)["records"]
    assert (plan_record["id"], plan_record["locator"], plan_record["body"]) == (ids[0], plan.locator, plan.body)
    assert plan_record["path"].endswith("/teams/General.json")
    saved, = plan_record["interpretations"]
    assert saved["claim_id"] is None
    assert saved["interpretation"]["projectable"] is False
    assert saved["interpretation"]["citation"]["locator"] == plan.locator
    assert listed(valid_at=before_report) == []
    assert listed() == [{"fact_key": "station:brussels.operating_status", **fact(scope["valid_at"])}]
    assert browse(known_at="2026-01-01T00:00:00Z")["records"] == []
    registered = browse(known_at=registered_at.isoformat())["records"]
    assert {r["id"]: r["interpretations"] for r in registered} == dict.fromkeys(ids, [])
    assert browse(scenario_id=S1)["records"] == []
    other_projection = client.get("/api/facts/station:brussels.operating_status", params={"scenario_id": S1})
    other_projection = other_projection.raise_for_status().json()["projection_id"]
    assert other_projection != projection
    assert browse(projection_id=other_projection)["records"] == []

    page = browse(limit=1)
    remainder = browse(limit=1, after=page["next_after"])
    assert [r["id"] for r in page["records"] + remainder["records"]] == sorted(ids)
    assert remainder["next_after"] is None


def test_indexed_correction_is_evidence_and_independent_report_projects(client, dataset):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "circuit:report", "type": "circuit", "aliases": ["150.1529"]},
        {"id": "contact:antoine@example.test", "type": "contact", "aliases": ["Antoine Degraeve"],
         "rosters": {S3: {}}},
    ]}).raise_for_status()

    def records(scenario, filename, locators):
        return [
            {"locator": r.locator, "conversation": r.conversation, "body": r.body, "metadata": r.metadata,
             "source_time": r.source_time.isoformat(), "source_time_text": r.source_time_text}
            for r in _sample(scenario, f"teams/{filename}") if r.locator in locators
        ]

    source = records(S1, "Regions.json", {"/messages/3", "/messages/4"})
    _, ids, submit = _submit_source_records(client, "Regions.json", S1, source)
    communication = {"kind": "communication", "name": "fault_location", "subject": "380.141",
                     "modality": "asserted", "line": 1}
    original, paraphrase = submit(0, [communication, {**communication, "value": "paraphrased location"}])
    assert paraphrase["rejection"] == "non-property value must be a verbatim excerpt"
    assert original["interpretation"]["value"] is None
    assert original["interpretation"]["citation"]["quote"] == source[0]["body"]
    link = {"source": 1, "line": 1, "record_id": ids[0], "quote": source[0]["body"]}
    amendment = {**communication, "corrects": 1, "context": [link]}
    amended, wrong_source, wrong_kind = submit(1, [
        amendment,
        {**amendment, "context": [{**link, "record_id": ids[1]}]},
        {**amendment, "kind": "corrects"},
    ])
    assert wrong_source["rejection"] == "literal record ID does not match the selected preceding source"
    assert wrong_kind["rejection"] == "unsupported kind or modality"
    assert original["claim_id"] is None and amended["claim_id"] is None
    correction = amended["interpretation"]
    assert correction["corrects_record_id"] == ids[0]
    assert correction["context"][0]["quote"] == source[0]["body"]

    source = records(S3, "General.json", {"/messages/25"})
    _, _, submit = _submit_source_records(client, "General.json", S3, source)
    observation = {"kind": "property", "name": "operating_status", "value": "in_service",
                   "subject": "150.1529", "modality": "observed", "line": 1}
    report, metadata_time, wrong_quote = submit(0, [
        {**observation, "evidence": source[0]["body"]},
        {**observation, "time_text": source[0]["source_time"]},
        {**observation, "evidence": "not in the source"},
    ])
    assert wrong_quote["rejection"] == "literal quote does not match the selected source line"
    assert metadata_time["rejection"] == "time_text is not grounded in cited evidence"
    assert metadata_time["claim_id"] is None
    assert report["interpretation"]["time_basis"] == "inferred_source"
    assert report["interpretation"]["event_at"] == "2027-02-25T13:21:00Z"
    claim = client.get(f"/api/claims/{report['claim_id']}").raise_for_status().json()
    assert claim["source_id"] == "antoine@example.test" and claim["value"] == "in_service"
    assert claim["provenance"]["origin"]["type"] == "independent"
    assert claim["provenance"]["citation"]["quote"] == source[0]["body"]


def test_dual_citation_rejects_unique_quote_on_another_line(client, dataset):
    path = "General.json"
    record = {"locator": "/messages/1", "conversation": "General", "body": "Briefing in Room A\nBriefing in Room B",
              "metadata": {}, "source_time": "2027-01-19T13:30:00Z", "source_time_text": None}
    _, _, submit = _submit_source_records(client, path, S1, [record])
    rejected, = submit(0, [{"kind": "communication", "modality": "asserted", "name": "briefing_location",
                            "line": 1, "evidence": "Briefing in Room B"}])
    assert rejected["rejection"] == "literal quote does not match the selected source line"
    assert rejected["claim_id"] is None


def test_literal_value_is_resolved_only_inside_the_selected_line(client, dataset):
    line = "À 13:15: équipe prête; prêt prêt."
    body = f"{line}\nDétail supplémentaire.\n{line}"
    record = {"locator": "/messages/1", "conversation": "Operations", "body": body,
              "metadata": {}, "source_time": "2027-01-19T13:30:00Z", "source_time_text": None}
    _, _, submit = _submit_source_records(client, "General.json", S1, [record])
    report = {"kind": "communication", "modality": "asserted", "name": "status_report", "line": 3,
              "value": "équipe prête"}
    accepted, outside, missing, ambiguous, unsupported, offsets = submit(0, [
        report,
        {**report, "value": "Détail"},
        {**report, "value": "équipe sur place"},
        {**report, "value": "prêt"},
        {**report, "subject": "Brussels-Sud"},
        {**report, "value_span": [0, 7]},
    ])
    evidence = accepted["interpretation"]
    start = body.rindex("équipe prête")
    assert evidence["citation"]["start"] == body.rindex(line)
    assert evidence["value_citation"] == {"record_id": evidence["citation"]["record_id"],
                                         "locator": record["locator"], "start": start,
                                         "end": start + len(report["value"]), "quote": report["value"]}
    assert body[start:evidence["value_citation"]["end"]] == evidence["value"]
    assert outside["rejection"] == missing["rejection"] == "non-property value must be a verbatim excerpt"
    assert ambiguous["rejection"] == "literal value is ambiguous within the selected evidence"
    assert unsupported["rejection"] == "subject is not grounded in cited evidence"
    assert offsets["rejection"] == "candidate has unsupported structure"
    assert all(r["claim_id"] is None for r in (accepted, outside, missing, ambiguous, unsupported, offsets))


def test_email_prompt_keeps_original_nonblank_slots_and_proposal_evidence(client, dataset):
    root = dataset.parents[2]
    dataset.unlink()
    relative = Path(SCENARIOS[S1]) / "email/1727_EXERCISE_Proposed_public_call_to_reduce_.eml"
    destination = root / relative
    destination.parent.mkdir()
    copyfile(DATA / relative, destination)
    original, = _sample(S1, str(Path("email") / destination.name))
    lines = original.body.split("\n")

    class Model:
        version = "email-slot-qa"

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            current = json.loads(messages[1]["content"])["current"]
            assert current["lines"] == [
                {"line_id": i, "text": line} for i, line in enumerate(lines, 1) if line.strip()
            ]
            assert "integer line_id" in messages[0]["content"]
            slot, = [item["line_id"] for item in current["lines"] if item["text"].startswith("EN:")]
            outside_proposal, = [item["line_id"] for item in current["lines"] if item["text"].startswith("Important:")]
            blank = next(i for i, line in enumerate(lines, 1) if not line.strip())
            proposal = {"kind": "communication", "name": "proposed_communication", "modality": "planned", "line": slot}
            candidates = [
                proposal, {**proposal, "line": blank}, {**proposal, "line": len(lines) + 1},
                {**proposal, "line": [slot, lines[slot - 1]]},
                {**proposal, "modality": "asserted"},
                {**proposal, "kind": "work", "name": "invented_work_state"},
                {**proposal, "line": outside_proposal, "name": "source_report", "modality": "asserted"},
            ]
            return json.dumps({"candidates": candidates}), Decimal(0)

    _run(client, Model(), root)
    accepted, empty, outside, pair, promoted, invented, actual = _query("""
        SELECT r.body, r.locator, c.interpretation, c.claim_id, c.rejection
        FROM import_records r JOIN import_extractions e ON e.record_id=r.id
        JOIN import_candidates c ON c.extraction_id=e.id ORDER BY c.ordinal
    """)
    assert accepted["body"] == original.body and accepted["locator"] == "mime:1"
    citation = accepted["interpretation"]["citation"]
    assert accepted["body"][citation["start"]:citation["end"]] == citation["quote"]
    assert citation["locator"] == "mime:1" and accepted["interpretation"]["modality"] == "planned"
    assert all(row["claim_id"] is None for row in (accepted, empty, outside, pair, promoted, invented, actual))
    assert empty["rejection"] == "a nonempty verbatim evidence quote is required"
    assert outside["rejection"] == "source line is outside the cited record"
    assert pair["rejection"] == "source line must be a positive integer"
    assert promoted["rejection"] == "explicitly proposed wording must be planned"
    assert invented["rejection"] == "unsupported document evidence kind, modality or name"
    assert actual["interpretation"]["modality"] == "asserted"


def test_workbook_empty_result_keeps_pinned_pending_resource_as_evidence(client, dataset):
    path = "Crisis_Logging_SYN-2027-S1.xlsx"
    row, = [r for r in _sample(S1, f"logging/{path}") if r.locator == "'SUD Bastogne 220 kV'!11:11"]
    assert row.metadata["row_hidden"]
    records = [{"locator": row.locator, "conversation": row.conversation, "body": row.body,
                "source_time": row.source_time.isoformat() if row.source_time else None, "source_time_text": row.source_time_text,
                "metadata": row.metadata}]
    _, ids, submit = _submit_source_records(client, path, S1, records, channel="logging")
    evidence, = submit(0, {"candidates": []})
    item = evidence["interpretation"]
    citation = item["citation"]
    assert citation["record_id"] == ids[0] and citation["locator"] == "'SUD Bastogne 220 kV'!D11"
    assert citation["quote"] == row.body[citation["start"]:citation["end"]] == "canons à chaleur toujours attendus"
    assert item["extraction_rule"] == "workbook-pending-resources-v1"
    assert (item["kind"], item["name"], item["modality"]) == ("communication", "work_update", "asserted")
    assert evidence["claim_id"] is None and "grouping" not in item and item["corrects_record_id"] is None
    assert not _query("SELECT id FROM ontology_tasks") and not _query("SELECT id FROM claims")


def test_workbook_pending_fallback_uses_only_authored_cells_and_preserves_rejection(client, dataset, tmp_path):
    path = tmp_path / "resources.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "Equipment still awaited"
    for cell_values in [
        ("Tools still awaited",),
        ("Onderdelen nog niet ontvangen",),
        ("Tools received",),
        ("Equipment", "still awaited"),
        ('="Tools still awaited"',),
        ("Tools not yet received",),
    ]:
        sheet.append(cell_values)
    book.save(path)
    rows = parse_dataset_source(tmp_path, path, "logging", path.read_bytes())
    records = [{"locator": r.locator, "conversation": r.conversation, "body": r.body, "metadata": r.metadata,
                "source_time": f"2027-01-19T13:00:{i:02}Z", "source_time_text": None}
               for i, r in enumerate(rows)]
    _, _, submit = _submit_source_records(client, path.name, S1, records, channel="logging", with_context=False)
    for i, wanted in [(0, "Tools still awaited"), (1, "Onderdelen nog niet ontvangen")]:
        accepted, = submit(i, [])
        assert accepted["interpretation"]["citation"]["quote"] == wanted
        assert accepted["claim_id"] is None
    for i in (2, 3, 4):
        assert not submit(i, [])
    rejected, = submit(5, [{"kind": "work", "modality": "planned", "name": "supply", "line": 99}])
    assert rejected["rejection"] == "source line is outside the cited record"
    assert rejected["interpretation"] is None
    _, _, other = _submit_source_records(client, "resources.txt", S1, records[:1], channel="notes")
    assert not other(0, [])


def test_mislabelled_plan_does_not_anchor_an_occurrence(client, dataset):
    sources = _DocumentImport(client, "grid-v1")
    body = "220.142 is to be restored at 14:10 under order JOB-1."
    occurrence = sources.report("planned-restoration", "2027-01-19T13:00:00Z", body,
                                kind="occurrence", name="equipment_restoration", subject="220.142",
                                modality="action_taken", occurrence_reference="JOB-1", occurrence_state="open")
    assert occurrence["resolved_subject_id"] == "circuit:test"
    assert occurrence["grouping"]["status"] == "unresolved" and "group_id" not in occurrence["grouping"]
    work = sources.report("planned-work", "2027-01-19T13:00:00Z", body, kind="work", name="restore",
                          subject="220.142", modality="planned", work_reference="JOB-1", work_state="planned")
    assert work["grouping"]["status"] == "anchor" and work["grouping"]["state"] == "planned"


def test_planned_work_keeps_explicit_assignee_and_rejects_invented_optional_fields(client, dataset):
    body = "Amélie Masson will restore 220.142 at 14:10."
    record = {"locator": "/messages/1", "conversation": "Operations", "body": body, "metadata": {},
              "source_time": "2027-01-19T13:00:00Z", "source_time_text": None}
    _, _, submit = _submit_source_records(client, "General.json", S1, [record])
    work = {"kind": "work", "name": "restore", "modality": "planned", "subject": "220.142",
            "line": 1, "time_text": "14:10", "work_state": "planned"}
    minimal, assigned, bad_value, bad_role = submit(0, [
        work,
        {**work, "participants": {"assignee": "Amélie Masson"}},
        {**work, "value": "restoration scheduled"},
        {**work, "participants": {"assignee": "Unknown Operator"}},
    ])
    assert minimal["interpretation"]["participants"] == {} and minimal["interpretation"]["value"] is None
    assert assigned["interpretation"]["resolved_assignee_id"] == "contact:amelie@example.test"
    assert assigned["interpretation"]["participants"] == {"assignee": "Amélie Masson"}
    assert all(row["claim_id"] is None for row in (minimal, assigned))
    assert assigned["interpretation"]["grouping"]["status"] != "anchor"
    assert bad_value["rejection"] == "non-property value must be a verbatim excerpt"
    assert bad_role["rejection"] == "participants must be grounded verbatim in current evidence"


def test_imported_same_source_correction_preserves_history(client, dataset):
    def record(index, minute, body):
        clock = f"2027-01-19T13:{minute:02}:00Z"
        return {"locator": f"/messages/{index}", "conversation": "Operations", "body": body,
                "source_time": clock, "source_time_text": clock, "metadata": {"attribution": {"sender": "Amélie Masson"}}}

    original = "220.142 interrupted load was 10 MW at 14:00."
    correction = "Correction: 220.142 interrupted load was 12 MW at 14:00."
    projection, ids, submit = _submit_source_records(client, "audit-correction.json", S1, [
        record(0, 1, original), record(1, 3, correction),
    ])
    base = {"kind": "property", "subject": "220.142", "name": "interrupted_load_mw", "modality": "observed",
            "time_text": "14:00"}
    initial, = submit(0, [{**base, "value": 10, "evidence": original}])
    known_before = datetime.now(UTC).isoformat()
    amended, = submit(1, [{**base, "value": 12, "line": 1, "corrects": 1,
                           "context": [{"source": 1, "line": 1}]}])
    known_after = datetime.now(UTC).isoformat()

    def read_at(valid, known):
        return client.get("/api/facts/circuit:test.interrupted_load_mw", params={
            "scenario_id": S1, "projection_id": projection, "valid_at": valid, "known_at": known,
        }).raise_for_status().json()

    assert read_at("2027-01-19T13:04:00Z", known_before)["fact"]["value"] == 10
    assert read_at("2027-01-19T13:02:00Z", known_after)["fact"]["value"] == 10
    current = read_at("2027-01-19T13:04:00Z", known_after)
    assert current["fact"]["value"] == 12
    assert {claim["value"] for claim in current["evidence"]} == {10, 12}
    fixed = client.get(f"/api/claims/{amended['claim_id']}").raise_for_status().json()
    assert fixed["corrects_claim_id"] == initial["claim_id"]


_GROUPING_RULE = """
occurrence_grouping:
  equipment_failure:
    asset_types: [circuit]
    window_seconds: 60
    eligible_states: [open, active, reopened]
"""


def _grouping_config(client, *, name="grid-grouping-v1", policy=_GROUPING_RULE):
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text().replace("version: grid-v1", f"version: {name}", 1)
    return client.post("/api/configurations", json={"yaml": profile + "\n" + policy})


@pytest.mark.parametrize("policy", [
    _GROUPING_RULE.replace("60", "0"),
    _GROUPING_RULE.replace("open, active, reopened", "closed"),
    _GROUPING_RULE.replace("[circuit]", "[undefined]"),
    _GROUPING_RULE.replace("window_seconds:", "unsupported:"),
])
def test_invalid_equipment_policy_rejected(client, policy):
    assert _grouping_config(client, policy=policy).status_code == 422


def test_equipment_grouping_obeys_window_lifecycle_reference_and_scenario(client, dataset):
    _grouping_config(client).raise_for_status()
    client.post("/api/reference-records", json={"config_version": "grid-grouping-v1", "records": [
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.142"]},
        {"id": "circuit:other", "type": "circuit", "aliases": ["220.143"]},
        {"id": "contact:amelie@example.test", "type": "contact", "aliases": ["Amélie Masson"], "rosters": {S1: {}}},
    ]}).raise_for_status()
    sources = _DocumentImport(client, "grid-grouping-v1")

    def report(label, clock, body, *, subject="220.142", name="equipment_failure", **fields):
        return sources.report(label, f"2027-01-19T13:{clock}Z" if clock else None, body,
                              kind="occurrence", name=name, subject=subject, **fields)["grouping"]

    opened = report("opened", "00:00", "Line 220.142 failed; incident EQ-1 opened.",
                    occurrence_reference="EQ-1", occurrence_state="open")
    exported = sources.report("exported-closure", "2027-01-19T13:02:00Z",
                              "Line 220.142 incident EQ-1 closed at 14:01.",
                              metadata={"snapshot": True, "attribution": {"sender": "Amélie Masson"}},
                              kind="occurrence", name="equipment_failure", subject="220.142",
                              occurrence_reference="EQ-1", occurrence_state="closed",
                              time_text="14:01", modality="observed")
    assert exported["grouping"]["status"] == "matched"
    assert exported["grouping"]["group_id"] == opened["group_id"]
    assert exported["grouping"]["state"] is None and not exported["grouping"]["terminal"]
    assert exported["attribution"]["status"] == "resolved" and exported["origin"]["type"] == "unknown"
    exported_header = report("overview-export", "00:03", "Status Open", subject=None, name="status_report",
                             metadata={"snapshot": True}, occurrence_state="active")
    assert exported_header["status"] == "unresolved" and exported_header["reason"] == "evidence_only_source"
    assert "group_id" not in exported_header
    observation = sources.report("boundary", "2027-01-19T13:01:00Z", "Line 220.142 failure is active.",
                                 metadata={"attribution": {"sender": "Amélie Masson"}},
                                 kind="occurrence", name="equipment_failure", subject="220.142",
                                 occurrence_state="active", modality="observed")
    assert observation["origin"]["type"] == "independent"
    boundary = observation["grouping"]
    assert boundary["group_id"] == opened["group_id"]
    assert boundary["reason"] == "equipment_window" and boundary["policy_version"] == "grouping-v3"
    assert boundary["target"]["prior_state"] == "open"
    assert boundary["target"]["anchor"]["event_at"] == "2027-01-19T13:00:00Z"
    cross = report("across", "01:01", "Line 220.142 incident EQ-1 closed.", scenario=S2,
                   occurrence_reference="EQ-1", occurrence_state="closed")
    wrong = report("wrong", "01:01", "Line 220.143 incident EQ-1 closed.", subject="220.143",
                   occurrence_reference="EQ-1", occurrence_state="closed")
    assert [g["status"] for g in (cross, wrong)] == ["unresolved", "unresolved"]
    closed = report("closure", "01:02", "Line 220.142 incident EQ-1 closed.",
                    occurrence_reference="EQ-1", occurrence_state="closed")
    assert (closed["reason"], closed["group_id"], closed["terminal"]) == ("explicit_reference", opened["group_id"], True)
    reopened = report("reopened", "01:03", "Line 220.142 incident EQ-1 reopened.",
                      occurrence_reference="EQ-1", occurrence_state="reopened")
    assert reopened["previous_episode"]["group_id"] == opened["group_id"]
    assert reopened["group_id"] != opened["group_id"]
    update = report("update", "01:04", "Line 220.142 failure remains open.")
    assert update["group_id"] == reopened["group_id"]
    outside = report("outside", "02:04", "Line 220.142 failure still active.")
    assert outside["group_id"] not in (opened["group_id"], reopened["group_id"])
    undated = report("undated", None, "Line 220.142 failure reported.")
    assert undated["status"] == "anchor" and undated["evidence"]["event_at"] is None

    broad = report("regional", "03:00", "Regional outage reported at 220.142.", name="regional_outage")
    broad_again = report("regional-again", "03:01", "Regional outage reported at 220.142.", name="regional_outage")
    assert broad_again["group_id"] != broad["group_id"]

    one = report("one", "04:00", "220.143 fails; EQ-2 opened.", subject="220.143",
                 occurrence_reference="EQ-2", occurrence_state="open")
    two = report("two", "04:00", "220.143 failure logged as EQ-2.", subject="220.143",
                 occurrence_reference="EQ-2", occurrence_state="open")
    assert one["group_id"] != two["group_id"]
    explicit = report("two-explicit", "04:01", "220.143 EQ-2 closed.", subject="220.143",
                      occurrence_reference="EQ-2", occurrence_state="closed")
    inferred = report("two-inferred", "04:02", "220.143 failure reported again.", subject="220.143")
    for decision, reason in [(explicit, "ambiguous_reference"), (inferred, "ambiguous_inference")]:
        assert decision["reason"] == reason
        assert {candidate["group_id"] for candidate in decision["candidates"]} == {one["group_id"], two["group_id"]}
        assert "group_id" not in decision


def test_source_described_work_matches_without_generating_tasks(client, dataset):
    sources = _DocumentImport(client, "grid-v1")

    def work(label, minute, body, *, subject="220.142", assignee=True, **fields):
        return sources.report(label, f"2027-01-19T13:{minute:02}:00Z", body, kind="work", name="inspect",
                              subject=subject, participants={"assignee": "Amélie Masson"} if assignee else {},
                              **fields)

    first = work("assignment1", 0, "Assign Amélie Masson to inspect 220.142 (JOB-1).",
                 work_reference="JOB-1", work_state="assigned")["grouping"]
    assert first["status"] == "anchor"
    bare = work("bare-completion", 1, "Amélie Masson says done.", subject=None, work_state="completed")
    assert bare["work_target"] is None and bare["grouping"]["reason"] == "no_eligible_target"

    second = work("assignment2", 2, "Assign Amélie Masson to another inspection of 220.142 (JOB-2).",
                  work_reference="JOB-2", work_state="assigned")["grouping"]
    ambiguous = work("ambiguous-work", 3, "Amélie Masson completed inspection of 220.142.", work_state="completed")
    assert ambiguous["grouping"]["reason"] == "ambiguous_inference" and ambiguous["work_target"] is None
    assert {row["group_id"] for row in ambiguous["grouping"]["candidates"]} == {first["group_id"], second["group_id"]}
    confirmed = work("confirmed", 4, "JOB-2 completed.", subject=None, assignee=False,
                     work_reference="JOB-2", work_state="completed")
    assert confirmed["work_target"]["group_id"] == second["group_id"]
    assert confirmed["grouping"]["terminal"]
    remaining = work("remaining", 5, "Amélie Masson completed inspection of 220.142.", work_state="completed")
    assert remaining["work_target"]["group_id"] == first["group_id"]
    assert remaining["grouping"]["reason"] == "work_assignment" and remaining["grouping"]["terminal"]
    late = work("late", 6, "Amélie Masson completed inspection of 220.142.", work_state="completed")
    assert late["work_target"] is None
    assert not _query("SELECT id FROM ontology_tasks")


@pytest.mark.parametrize("reassignment", ["resolved", "unknown", "conflicting"])
def test_unreferenced_work_completion_uses_latest_assignment(client, dataset, reassignment):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "contact:sam@example.test", "type": "contact", "aliases": ["Sam Lee"], "rosters": {S1: {}}},
    ]}).raise_for_status()
    sources = _DocumentImport(client, "grid-v1")

    def report(label, minute, body, state, *, assignee=None, reference=None):
        record = sources.add(label, f"2027-01-19T13:{minute:02}:00Z", body)
        result, _ = sources.extract(record, body, kind="work", name="inspect", subject="220.142",
                                    participants={"assignee": assignee} if assignee else {},
                                    work_reference=reference, work_state=state)
        return record, result

    _, initial = report("assignment", 0, "Assign Amélie Masson to inspect 220.142 (JOB-1).",
                        "assigned", assignee="Amélie Masson", reference="JOB-1")
    group_id = initial["grouping"]["group_id"]
    new_owner = "Unregistered Crew" if reassignment == "unknown" else "Sam Lee"
    assignment_id, update = report("reassignment", 1, f"Reassign JOB-1 inspection of 220.142 to {new_owner}.",
                                   "assigned", assignee=new_owner, reference="JOB-1")
    assert update["work_target"]["group_id"] == group_id
    if reassignment == "conflicting":
        report("conflicting-reassignment", 1, "Reassign JOB-1 inspection of 220.142 to Amélie Masson.",
               "assigned", assignee="Amélie Masson", reference="JOB-1")
    _, stale = report("stale-completion", 2, "Amélie Masson completed inspection of 220.142.",
                      "completed", assignee="Amélie Masson")
    assert stale["work_target"] is None

    # A progress update changes the lifecycle, not the assignment.
    progress_id, progress = report("progress", 3, "JOB-1 inspection of 220.142 started.",
                                   "started", reference="JOB-1")
    assert progress["work_target"]["group_id"] == group_id
    _, current = report("current-completion", 4, "Sam Lee completed inspection of 220.142.",
                        "completed", assignee="Sam Lee")
    if reassignment == "resolved":
        target = current["work_target"]
        assert target["group_id"] == group_id and current["grouping"]["terminal"]
        assert [row["record_id"] for row in target["assignment_evidence"]] == [assignment_id]
        assert [row["record_id"] for row in target["state_evidence"]] == [progress_id]
    else:
        assert current["work_target"] is None


def test_normalized_documents_keep_repeat_unknown_and_independent_reports(client, dataset):
    sources = _DocumentImport(client, "grid-v1")
    body = "220.142 in service."
    claim = _claim(body)
    snapshot = {"report_origin": {"type": "snapshot_entry", "series": "publisher:operations-log",
                                  "entry": "device-6", "revision": "measurement-48", "evidence": "table row ID and revision"}}
    independent = {"report_origin": {"type": "independent", "evidence": "signed field witness observation"}}
    first = sources.add("first-export", "2027-01-19T12:00:00Z", body, metadata=snapshot)
    repeat = sources.add("second-export", "2027-01-19T12:15:00Z", body, metadata=snapshot)
    witness = sources.add("signed-log", "2027-01-19T12:30:00Z", body, metadata=independent)
    unknown = sources.add("unsigned-log", "2027-01-19T12:45:00Z", body)
    foreign = sources.add("foreign-export", "2027-01-19T12:16:00Z", body, scenario=S2, metadata=snapshot)
    cross = sources.add("foreign-copy", "2027-01-19T13:00:00Z", body, scenario=S2, metadata={
        "report_origin": {"type": "copy_of", "record_id": first, "evidence": "explicit attachment reference"},
    })
    copy = sources.add("explicit-copy", "2027-01-19T13:01:00Z", body, metadata={
        "snapshot": True,
        "report_origin": {"type": "copy_of", "record_id": first, "evidence": "explicit attachment reference"},
    })
    conflict_body = "220.142 remains in service."
    conflict = sources.add("conflicting-revision", "2027-01-19T13:02:00Z", conflict_body, metadata=snapshot)
    for identifier, expected_type, reason, projects in [
        (first, "unknown", "first_seen_snapshot_entry", True),
        (repeat, "repeats", "stable_snapshot_entry_revision", False),
        (witness, "independent", "source_attested_report", True),
        (unknown, "unknown", "no_origin_evidence", True),
        (foreign, "unknown", "first_seen_snapshot_entry", True),
        (cross, "unknown", "invalid_origin_reference", False),
        (copy, "copy_of", "explicit_origin_reference", False),
        (conflict, "unknown", "ambiguous_snapshot_origin", False),
    ]:
        fields = _claim(conflict_body) if identifier == conflict else claim
        result, claim_id = sources.extract(identifier, fields["evidence"], **{k: v for k, v in fields.items() if k != "evidence"})
        origin = result["origin"]
        assert (origin["type"], origin["reason"], bool(claim_id)) == (expected_type, reason, projects)
        assert origin["policy_version"] == "grouping-v3"
        if identifier in (repeat, copy):
            assert origin["record_id"] == first and origin["locator"] == "page:2/paragraph:3"
    assert len(_query("SELECT id FROM import_records WHERE id = ANY(:ids)",
                      ids=[first, repeat, witness, unknown, foreign, cross, copy, conflict])) == 8
    assert len(_query("SELECT id FROM fact_versions")) == 4
    repeat_run = _DocumentImport(client, "grid-v1")
    assert repeat_run.add("second-export", "2027-01-19T12:15:00Z", body, metadata=snapshot) == repeat
    assert repeat_run.extract(repeat, body, kind="property", name="operating_status", value="in_service",
                              subject="220.142")[1] is None
    assert len(_query("SELECT id FROM fact_versions")) == 4


@pytest.mark.parametrize(("source", "second_id", "reference", "reason"), [
    ("whatsapp", None, None, "unresolved_relay"),
    ("whatsapp", "102", None, "unresolved_relay"),
    ("teams", "102", "101", "explicit_origin_reference"),
    ("teams", "101", "101", "ambiguous_origin_reference"),
    ("teams", "102", "102", "invalid_origin_reference"),  # The model cites 101.
])
def test_conversational_forward_preserves_report_without_second_observation(
    client, dataset, source, second_id, reference, reason,
):
    original = "220.142 in service."
    prefix = f"Forwarded from message {reference}:" if reference else "Forwarded:"
    entries = [(0, "101", "Amélie Masson", original)]
    if second_id:
        entries.append((1, second_id, "Sam Lee", original))
    entries.append((2, "103", "Sam Lee", f"{prefix} {original}"))
    if source == "whatsapp":
        dataset.write_text("".join(f"19/01/2027, 13:{minute:02} - {author}: {body}\n"
                                   for minute, _, author, body in entries), encoding="utf-8")
    else:
        dataset.unlink()
        path = dataset.parent.parent / "teams" / "Operations.json"
        path.parent.mkdir()
        path.write_text(json.dumps({"team": "Grid", "channel": "Operations", "messages": [
            {"id": message_id, "createdDateTime": f"2027-01-19T13:{minute:02}:00Z",
             "from": {"user": {"displayName": author}}, "body": {"content": body}}
            for minute, message_id, author, body in entries
        ]}), encoding="utf-8")

    class Model:
        version = "lineage-qa"

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            request = json.loads(messages[1]["content"])
            body = request["current"]["body"]
            claim = _claim(body)
            del claim["evidence"]
            claim["line"] = 1
            claim["modality"] = "observed"
            if body.startswith("Forwarded"):
                earlier = request["preceding"][0]
                claim.update(origin=earlier["record_id"], context=[{"record_id": earlier["record_id"], "quote": original}])
            return json.dumps([claim]), Decimal(0)

    _run(client, Model(), dataset.parents[2])
    first, *others, forwarded = _query("""
        SELECT e.record_id, c.interpretation->'origin' AS origin, c.claim_id
        FROM import_candidates c JOIN import_extractions e ON e.id = c.extraction_id
        JOIN import_records r ON r.id = e.record_id ORDER BY r.source_time
    """)
    assert first["origin"]["type"] == "independent" and first["claim_id"]
    assert forwarded["origin"]["reason"] == reason
    if reason == "explicit_origin_reference":
        assert forwarded["origin"]["type"] == "copy_of"
        assert forwarded["origin"]["record_id"] == first["record_id"]
        assert forwarded["origin"]["target_citation"]["quote"] == original
        assert forwarded["origin"]["source_reference"]["reference_text"] == prefix
    else:
        assert forwarded["origin"]["type"] == "unknown"
        assert "record_id" not in forwarded["origin"]
        if reason == "ambiguous_origin_reference":
            assert set(forwarded["origin"]["candidate_record_ids"]) == {first["record_id"], others[0]["record_id"]}
    assert forwarded["claim_id"] is None


def test_equipment_policy_is_opt_in_and_does_not_rewrite_old_decisions(client, dataset):
    profile = _GROUPING_RULE.replace("[open, active, reopened]", "[active]")
    _grouping_config(client, policy=profile).raise_for_status()
    client.post("/api/reference-records", json={"config_version": "grid-grouping-v1", "records": [
        {"id": "circuit:test", "type": "circuit", "aliases": ["220.142"]},
    ]}).raise_for_status()

    def report_batch(sources):
        body = "Equipment failure reported on 220.142."
        return [
            sources.report(f"versioned-{step}", f"2027-01-19T13:00:0{step}Z", body,
                           kind="occurrence", name="equipment_failure", subject="220.142",
                           occurrence_state=state)["grouping"]
            for step, state in enumerate(("open", "active", "active"))
        ]

    original = report_batch(_DocumentImport(client, "grid-v1"))
    assert len({decision["group_id"] for decision in original}) == 3
    with_policy = report_batch(_DocumentImport(client, "grid-grouping-v1"))
    assert with_policy[0]["group_id"] != with_policy[1]["group_id"]  # open is ineligible
    assert with_policy[2]["group_id"] == with_policy[1]["group_id"]
    assert with_policy[2]["target"]["prior_state"] == "active"
    assert report_batch(_DocumentImport(client, "grid-v1")) == original


def test_pinned_scenario_reports_missing_and_changed_files_before_dispatch(client, dataset):
    root = dataset.parents[2]
    selected = dataset.relative_to(root).as_posix()
    missing = f"{SCENARIOS[S1]}/email/0900_missing.eml"
    register = root / "audit.json"
    register.write_text(json.dumps({
        "corpus_revision": "a" * 40, "corpus_tree": "b" * 40,
        "files": [
            {"path": selected, "sha256": "0" * 64, "detail": {}},
            {"path": missing, "sha256": "1" * 64, "detail": {}},
        ],
    }))

    class Model:
        version = "inventory-qa"

        def estimate(self, messages):
            pytest.fail("unverified source must not reach the model")

    report = _run(client, Model(), root, manifest=import_conversations.load_manifest(register))
    assert report["status"] == "incomplete"
    assert report["corpus_revision"] == "a" * 40
    assert {row["path"]: row["status"] for row in report["files"]} == {
        selected: "digest_mismatch", missing: "missing",
    }
    assert not _query("SELECT id FROM import_records")


def test_s2_checkpoint_replays_saved_responses_without_duplicate_facts(client, dataset, fresh_client):
    root = dataset.parents[2]
    source = DATA / SCENARIOS[S2] / "teams" / "General.json"
    relative = source.relative_to(DATA).as_posix()
    destination = root / relative
    destination.parent.mkdir(parents=True)
    copyfile(source, destination)
    refs = [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud", "Brussels-Sud 150 kV"]},
        {"id": "contact:jeroen@example.test", "type": "contact",
         "aliases": ["Jeroen Pauwels"], "rosters": {S2: {}}},
    ]
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": refs}).raise_for_status()

    class Model:
        version = "s2-checkpoint-test"

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            current = json.loads(messages[1]["content"])["current"]
            property_claim = {"kind": "property", "name": "operating_status",
                              "value": "in_service", "modality": "asserted", "line": 1}
            candidates = {
                "/messages/27": [{**property_claim, "subject": "Brussels-Sud", "time_text": "09u40"}],
                "/messages/36": [{**property_claim, "subject": "Brussels-Sud 150 kV", "time_text": "09u40"}],
            }
            return json.dumps(candidates.get(current["locator"], [])), Decimal(0)

    capture = root / "responses.jsonl"
    with capture.open("w") as stream:
        first = _run(client, import_conversations.RecordingModel(Model(), stream), root, (S2,))
    first_team = next(row for row in first["files"] if row["path"] == relative)
    records = {r["locator"]: r for r in first_team["records"]}
    assert records["/messages/27"]["candidate_count"] == 1
    assert records["/messages/36"]["candidate_count"] == 1
    assert records["/messages/0"]["status"] == "zero_claims"

    fact_params = {"scenario_id": S2, "projection_id": first["projection_id"],
                   "known_at": datetime.now(UTC).isoformat()}
    route = "/api/facts/station:810.operating_status"
    before = client.get(route, params={**fact_params, "valid_at": "2027-02-11T08:40:59Z"}).raise_for_status().json()
    after = client.get(route, params={**fact_params, "valid_at": "2027-02-11T08:41:00Z"}).raise_for_status().json()
    assert before["fact"] is None
    assert after["fact"]["value"] == "in_service"
    assert after["fact"]["observed_at"] == "2027-02-11T08:40:00Z"
    assert after["fact"]["source_available_at"] == "2027-02-11T08:41:00Z"
    claim, = after["evidence"]
    source_ref = claim["provenance"]["citation"]
    assert source_ref["locator"] == "/messages/36"
    assert source_ref["path"] == relative
    assert source_ref["sha256"] == sha256(destination.read_bytes()).hexdigest()
    assert claim["source_id"] == "jeroen@example.test"

    repeat = _run(client, import_conversations.ReplayModel(capture), root, (S2,))
    assert repeat["projection_id"] == first["projection_id"]
    assert repeat["record_counts"]["reused"] == len(first_team["records"])
    assert _query("SELECT count(*) AS n FROM claims") == [{"n": 1}]
    assert _query("SELECT count(*) AS n FROM fact_versions") == [{"n": 1}]

    replay = import_conversations.ReplayModel(capture)
    with fresh_client() as clean:
        _seed_grid_refs(clean)
        clean.post("/api/reference-records", json={"config_version": "grid-v1", "records": refs}).raise_for_status()
        assert _query("SELECT count(*) AS n FROM claims") == [{"n": 0}]
        fresh = _run(clean, replay, root, (S2,))
        assert fresh["projection_id"] != first["projection_id"]
        assert fresh["record_counts"] == first["record_counts"]
        params = {**fact_params, "projection_id": fresh["projection_id"], "known_at": datetime.now(UTC).isoformat()}
        fresh_before = clean.get(route, params={**params, "valid_at": "2027-02-11T08:40:59Z"}).raise_for_status().json()
        fresh_after = clean.get(route, params={**params, "valid_at": "2027-02-11T08:41:00Z"}).raise_for_status().json()
        assert fresh_before["fact"] is None
        for field in ("value", "observed_at", "source_available_at"):
            assert fresh_after["fact"][field] == after["fact"][field]
        assert fresh_after["evidence"][0]["provenance"]["citation"] == source_ref
        assert _query("SELECT count(*) AS n FROM claims") == [{"n": 1}]
        assert _query("SELECT count(*) AS n FROM fact_versions") == [{"n": 1}]
    assert replay.attempt([{"role": "user", "content": "different prompt"}]).error == (
        "No saved response for this exact prompt and tool"
    )


@pytest.mark.parametrize(("body", "quote", "projects"), [
    ("220.142 is not in service.", "220.142", False),
    ("220.142 is in service.", "220.142", False),
    ("220.142 isn't in service.", None, False),
    ("220.142 isn’t in service.", None, False),
    ("220.142 is in service. The crew has not arrived yet.", None, True),
    ("220.142 awaits inspection. 220.143 is in service.", None, False),
    ("No power was restored to 220.142.", None, False),
    ("220.142 niet onder spanning.", None, False),
    ("220.142 is in service, but the crew has not arrived.", None, True),
    ("220.142 inspection and 220.143 in service.", None, False),
])
def test_state_projection_uses_the_cited_assertion_and_its_polarity(client, dataset, body, quote, projects):
    source = [{"locator": "/messages/0", "conversation": "Operations", "body": body,
               "source_time": "2027-01-19T13:00:00Z", "source_time_text": "2027-01-19T13:00:00Z",
               "metadata": {"attribution": {"sender": "Amélie Masson"}}}]
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "circuit:other", "type": "circuit", "aliases": ["220.143"]},
    ]}).raise_for_status()
    _, _, submit = _submit_source_records(client, "state-polarity.json", S1, source)
    result, = submit(0, [_claim(quote or body)])
    assert result["interpretation"]["citation"]["quote"] == (quote or body)
    assert result["interpretation"]["projectable"] is projects
    assert bool(result["claim_id"]) is projects


def test_combined_interpretation_does_not_reuse_either_v9_receipt(client, dataset, monkeypatch):
    body = "220.142 in service."
    dataset.write_text(f"19/01/2027, 13:01 - Amélie Masson: {body}\n")
    root = dataset.parents[2]
    version, render = import_evidence.VERSION, import_evidence.messages

    class Model:
        version = "version-reuse-qa"

        def __init__(self, candidates):
            self.candidates = candidates
            self.calls = 0

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            self.calls += 1
            return json.dumps(self.candidates), Decimal(0)

    def alternate_prompt(*args, **kwargs):
        messages = render(*args, **kwargs)
        payload = json.loads(messages[1]["content"])
        messages[1]["content"] = json.dumps({**payload, "legacy_shape": True})
        return messages

    monkeypatch.setattr(import_evidence, "VERSION", "conversational-v9")
    first = _run(client, Model([_claim(body)]), root)
    monkeypatch.setattr(import_evidence, "messages", alternate_prompt)
    second = _run(client, Model([]), root)
    assert first["projection_id"] == second["projection_id"]
    assert second["record_counts"] == {"zero_claims": 1}

    monkeypatch.setattr(import_evidence, "messages", render)
    monkeypatch.setattr(import_evidence, "VERSION", version)
    current = Model([_claim(body)])
    combined = _run(client, current, root)
    assert version not in {"conversational-v9", "conversational-v10"}
    assert combined["projection_id"] != first["projection_id"] and current.calls == 1
    assert _query("SELECT count(*) AS n FROM fact_versions WHERE projection_id = :id",
                  id=first["projection_id"]) == [{"n": 1}]
    assert _run(client, current, root)["record_counts"] == {"reused": 1}
    assert current.calls == 1


def test_replay_preserves_rejected_attempt_after_charge_exceeds_bound(client, dataset, tmp_path):
    class Model:
        version = "over-budget-replay-qa"

        def estimate(self, messages):
            return Decimal(".01")

        def complete(self, messages):
            return "[]", Decimal(".02")

    root = dataset.parents[2]
    capture = tmp_path / "over-bound.jsonl"
    with capture.open("w") as stream:
        first = _run(client, import_conversations.RecordingModel(Model(), stream), root)
    repeat = _run(client, import_conversations.ReplayModel(capture), root)
    assert repeat["status"] == first["status"] == "incomplete"
    assert repeat["error"] == first["error"] == "charge_outside_bound"
    assert repeat["record_counts"] == first["record_counts"]
    assert Decimal(repeat["spent_usd"]) == 0
    assert _query("SELECT status FROM import_extractions") == [{"status": "failed"}, {"status": "failed"}]
    assert not _query("SELECT * FROM import_candidates")


def test_failed_inventory_preserves_every_selected_manifest_path(tmp_path):
    root = tmp_path / "corpus"
    root.mkdir()
    (root / SCENARIOS[S1]).symlink_to(tmp_path, target_is_directory=True)
    path = f"{SCENARIOS[S1]}/email/0900_message.eml"
    manifest = import_conversations.CorpusManifest("a" * 40, "b" * 40, {path: "0" * 64, "README.md": "1" * 64})

    class Model:
        version = "traversal-failure-qa"

    def api(*args, **kwargs):
        pytest.fail("failed inventory must not upload sources")

    report = import_conversations.run_import(api, Model(), root, DATASET_ID, [S1], "grid-v1", manifest=manifest)
    assert report["status"] == "incomplete"
    assert report["source_counts"] == {"unprocessed": 2}
    assert {row["path"]: (row["status"], row["expected_sha256"]) for row in report["files"]} == {
        path: ("unprocessed", "0" * 64), "README.md": ("unprocessed", "1" * 64),
    }
    assert all(row["error"] for row in report["files"])


@pytest.mark.parametrize(("format_name", "row"), [
    ("ultrahack-extraction-responses-v1", {"output": "[]"}),
    ("ultrahack-extraction-responses-v2", {
        "output": "[]", "error": "Provider charge exceeded the bound", "stop": "charge_outside_bound",
    }),
])
def test_replay_rejects_captures_with_unproven_or_contradictory_outcomes(tmp_path, format_name, row):
    capture = tmp_path / "unsafe.jsonl"
    header = {"format": format_name, "model_version": "replay-format-qa"}
    capture.write_text(json.dumps(header) + "\n" + json.dumps({"prompt_sha256": "a" * 64, **row}) + "\n")
    with pytest.raises(ValueError, match="Invalid saved attempt|Invalid saved-attempt"):
        import_conversations.ReplayModel(capture)


@pytest.mark.parametrize(("filename", "locator", "subject", "asset_id", "projects"), [
    ("NCCN_liaison.json", "/messages/7", "Pepingen", "station:1590", False),
    ("CCC.json", "/messages/17", "Pepingen", "station:1590", False),
    ("Regions.json", "/messages/9", "Halle-Zuid", "station:837", True),
])
def test_s2_state_is_grounded_in_the_named_station(client, dataset, filename, locator, subject, asset_id, projects):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
        {"id": "station:837", "type": "station", "aliases": ["Halle-Zuid"]},
        {"id": "station:841", "type": "station", "aliases": ["Sint-Pieters-Leeuw-West"]},
        {"id": "circuit:other", "type": "circuit", "aliases": ["220.143"]},
    ]}).raise_for_status()
    record = next(r for r in _sample(S2, f"teams/{filename}") if r.locator == locator)
    projection, _, submit = _submit_source_records(client, filename, S2, [
        {"locator": record.locator, "conversation": record.conversation, "body": record.body,
         "source_time": record.source_time.isoformat(), "source_time_text": record.source_time_text,
         "metadata": record.metadata}
    ])
    interpretation, = submit(0, [{
        "kind": "property", "subject": subject, "name": "operating_status",
        "value": "in_service", "modality": "asserted", "line": 1,
    }])
    assert interpretation["interpretation"]["resolved_subject_id"] == asset_id
    assert interpretation["interpretation"]["citation"]["quote"] == record.body
    assert bool(interpretation["claim_id"]) is projects
    fact = client.get(f"/api/facts/{asset_id}.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": record.source_time.isoformat(),
        "known_at": datetime.now(UTC).isoformat(),
    }).raise_for_status().json()["fact"]
    assert bool(fact) is projects
    if projects:
        assert fact["observed_at"] == "2027-02-11T09:21:00Z"


@pytest.mark.parametrize("earlier,reply,citation,projects,rejection", [
    ("Confirm the status of Brussels-Sud 150 kV.", "It is back in service.", {"line": 1}, True, None),
    ("Confirm the status of Brussels-Sud 150 kV and Pepingen.", "It is back in service.",
     {"line": 1}, False, None),
    ("Confirm the status of Brussels-Sud 150 kV and Pepingen.", "It is back in service.",
     {"quote": "Brussels-Sud 150 kV"}, False, None),
    ("Confirm the status of Brussels-Sud 150 kV.", "It is back in service.", None,
     False, "subject is not grounded in cited evidence"),
    ("Brussels-Sud 150 kV is in service.", "It has been inspected.", {"line": 1}, False, None),
    ("Confirm the status of Brussels-Sud 150 kV.", "Pepingen is back in service.", {"line": 1}, False, None),
    ("Confirm the status of Brussels-Sud 150 kV.", "It is clear the crew restored power.",
     {"line": 1}, False, None),
])
def test_enum_reply_requires_an_unambiguous_cited_antecedent(client, dataset, earlier, reply, citation,
                                                             projects, rejection):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud 150 kV"]},
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
    ]}).raise_for_status()
    report_time = "2027-02-11T08:41:00Z"
    projection, ids, submit = _submit_source_records(client, "reply.json", S2, [
        {"locator": f"/messages/{index}", "conversation": "reply", "body": body,
         "source_time": when, "source_time_text": when, "metadata": {}}
        for index, (body, when) in enumerate([(earlier, "2027-02-11T08:40:00Z"), (reply, report_time)])
    ])
    context = []
    if citation is not None:
        context = [{"source": 1, **citation} if "line" in citation else {"record_id": ids[0], **citation}]
    candidate, = submit(1, [{
        "kind": "property", "subject": "Brussels-Sud 150 kV", "name": "operating_status",
        "value": "in_service", "modality": "asserted", "line": 1, "context": context,
    }])
    assert candidate["rejection"] == rejection
    assert bool(candidate["claim_id"]) is projects
    response = client.get("/api/facts/station:810.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": report_time,
        "known_at": datetime.now(UTC).isoformat(),
    }).raise_for_status().json()
    assert bool(response["fact"]) is projects
    if projects:
        assert response["fact"]["observed_at"] == report_time
        evidence, = response["evidence"]
        assert evidence["provenance"]["citation"]["quote"] == reply
        antecedent, = evidence["provenance"]["context"]
        assert antecedent["record_id"] == ids[0] and antecedent["quote"] == earlier


@pytest.mark.parametrize("intervening,reply,context_indexes,projects", [
    (None, "Update on Pepingen:\nIt is back in service.", [0], False),
    ("Switching to Pepingen.", "It is back in service.", [0, 1], False),
    ("Switching to Pepingen.", "It is back in service.", [0], False),
    ("Thank you for the update.", "It is back in service.", [0], True),
    ("Switching to Pepingen.", "Brussels-Sud 150 kV is back in service.", [0], True),
])
def test_enum_reply_checks_topic_changes_even_outside_cited_context(client, dataset, intervening, reply,
                                                                      context_indexes, projects):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud 150 kV"]},
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
    ]}).raise_for_status()
    report_time = "2027-02-11T08:42:00Z"
    messages = [("Confirm the status of Brussels-Sud 150 kV.", "2027-02-11T08:40:00Z")]
    if intervening:
        messages.append((intervening, "2027-02-11T08:41:00Z"))
    messages.append((reply, report_time))
    projection, _, submit = _submit_source_records(client, "topic.json", S2, [
        {"locator": f"/messages/{index}", "conversation": "topic", "body": body,
         "source_time": when, "source_time_text": when, "metadata": {}}
        for index, (body, when) in enumerate(messages)
    ])
    candidate, = submit(len(messages) - 1, [{
        "kind": "property", "subject": "Brussels-Sud 150 kV", "name": "operating_status",
        "value": "in_service", "modality": "asserted", "line": len(reply.splitlines()),
        "context": [{"source": 1, "line": 1}],
    }], context_indexes=context_indexes)
    assert candidate["rejection"] is None
    assert bool(candidate["claim_id"]) is projects
    response = client.get("/api/facts/station:810.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": report_time,
        "known_at": datetime.now(UTC).isoformat(),
    }).raise_for_status().json()
    assert bool(response["fact"]) is projects


def test_prepared_extraction_detects_new_intervening_record(client, dataset):
    registration = {
        "run_id": str(uuid4()), "dataset_id": DATASET_ID, "scenario_ids": [S2], "scenario_id": S2,
        "config_version": "grid-v1", "model_version": "topic-qa", "channel": "teams", "error": None,
    }

    def register(filename, locator, minute, body):
        when = f"2027-02-11T08:{minute}:00Z"
        response = client.post("/api/source-evidence", headers=AUTH, json={
            **registration, "path": f"{SCENARIOS[S2]}/teams/{filename}", "sha256": sha256(body.encode()).hexdigest(),
            "records": [{"locator": locator, "conversation": "topic", "body": body,
                         "source_time": when, "source_time_text": when, "metadata": {}}],
        }).raise_for_status().json()
        return response["record_ids"][0]

    earlier = register("request.json", "/messages/0", 40, "Confirm the status of Brussels-Sud 150 kV.")
    reply = register("reply.json", "/messages/2", 42, "It is back in service.")
    params = {"run_id": registration["run_id"], "context_ids": [earlier]}
    route = f"/api/source-evidence/{reply}/extraction"
    prepared = client.get(route, headers=AUTH, params=params).raise_for_status().json()
    register("switch.json", "/messages/1", 41, "Switching to Pepingen.")
    refreshed = client.get(route, headers=AUTH, params=params).raise_for_status().json()
    assert prepared["messages"] == refreshed["messages"]
    assert prepared["interpretation_key"] != refreshed["interpretation_key"]
    attempted = client.post("/api/claims", headers=AUTH, json={"source_extraction": {
        **params, "record_id": reply, "interpretation_key": prepared["interpretation_key"],
        "output": "[]", "error": None, "max_charge_usd": "0", "charged_usd": "0",
    }}).raise_for_status().json()
    assert attempted["status"] == "failed"
    assert attempted["error"] == "interpretation inputs changed after preparation"


def test_reinterpreting_reply_matches_clean_import_and_preserves_knowledge_time(client, dataset):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud 150 kV"]},
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
    ]}).raise_for_status()
    request = ("request", "08:40:00", "Confirm the status of Brussels-Sud 150 kV.")
    neutral = ("acknowledgement", "08:40:30", "Thank you.")
    switch = ("switch", "08:41:00", "Switching to Pepingen.")
    reply = ("reply", "08:42:00", "It is back in service.")
    valid_at = "2027-02-11T08:42:00Z"
    capture = json.dumps([{"kind": "property", "modality": "asserted", "subject": "Brussels-Sud 150 kV",
                           "name": "operating_status", "value": "in_service", "line": 1,
                           "context": [{"source": 1, "line": 1}]}])

    def register(run, model, item):
        label, clock, body = item
        when = f"2027-02-11T{clock}Z"
        response = client.post("/api/source-evidence", headers=AUTH, json={
            "run_id": run, "dataset_id": DATASET_ID, "scenario_ids": [S2], "scenario_id": S2,
            "config_version": "grid-v1", "model_version": model, "channel": "teams", "error": None,
            "path": f"{SCENARIOS[S2]}/teams/{label}.json", "sha256": sha256(body.encode()).hexdigest(),
            "records": [{"locator": "/messages/0", "conversation": "topic", "body": body,
                         "source_time": when, "source_time_text": when, "metadata": {}}],
        }).raise_for_status().json()
        return response["projection_id"], response["record_ids"][0]

    def project(run, request_id, reply_id, output=capture):
        params = {"run_id": run, "context_ids": [request_id]}
        prepared = client.get(f"/api/source-evidence/{reply_id}/extraction", headers=AUTH,
                              params=params).raise_for_status().json()
        if prepared["status"] != "pending":
            return prepared
        return client.post("/api/claims", headers=AUTH, json={"source_extraction": {
            **params, "record_id": reply_id, "interpretation_key": prepared["interpretation_key"],
            "output": output, "error": None, "max_charge_usd": "0", "charged_usd": "0",
        }}).raise_for_status().json()

    def read(projection, known_at=None):
        return client.get("/api/facts/station:810.operating_status", params={
            "scenario_id": S2, "projection_id": projection, "valid_at": valid_at,
            "known_at": known_at or datetime.now(UTC).isoformat(),
        }).raise_for_status().json()

    def clean(model, intervening):
        run = str(uuid4())
        _, request_id = register(run, model, request)
        for item in intervening:
            register(run, model, item)
        projection, reply_id = register(run, model, reply)
        assert project(run, request_id, reply_id)["status"] == "accepted"
        return read(projection)

    def assertion_view(response):
        fact = response["fact"]
        if fact is not None:
            fact = {key: value for key, value in fact.items() if key not in {"claim_id", "known_at"}}
        return fact, [item["provenance"] for item in response["evidence"] if item["retracted_at"] is None]

    run, model = str(uuid4()), "incremental-topic-qa"
    _, request_id = register(run, model, request)
    projection, reply_id = register(run, model, reply)
    assert project(run, request_id, reply_id)["status"] == "accepted"
    first = read(projection)
    claim_id = first["fact"]["claim_id"]
    known_at = first["fact"]["known_at"]
    assert first["fact"]["value"] == "in_service"

    register(run, model, neutral)
    assert project(run, request_id, reply_id)["status"] == "accepted"
    unchanged = read(projection)
    assert unchanged["fact"]["claim_id"] == claim_id
    assert unchanged["fact"]["known_at"] == known_at
    assert assertion_view(unchanged) == assertion_view(clean("clean-neutral-qa", [neutral]))

    register(run, model, switch)
    assert project(run, request_id, reply_id, "not JSON")["status"] == "failed"
    assert read(projection)["fact"]["claim_id"] == claim_id
    # Retrying an import starts a new run while retaining the same projection.
    retry = str(uuid4())
    for item in (request, neutral, switch, reply):
        assert register(retry, model, item)[0] == projection
    assert project(retry, request_id, reply_id)["status"] == "accepted"
    assert project(retry, request_id, reply_id)["status"] == "accepted"
    withdrawn = read(projection)
    historical = read(projection, known_at)
    assert assertion_view(withdrawn) == assertion_view(clean("clean-switch-qa", [neutral, switch])) == (None, [])
    assert historical["fact"] == first["fact"] and historical["evidence"] == first["evidence"]
    assert withdrawn["evidence"][0]["retracted_at"] > known_at
    counts, = _query("""
        SELECT (SELECT count(*) FROM claims WHERE projection_id = :projection) AS claims,
               (SELECT count(*) FROM fact_versions WHERE projection_id = :projection) AS facts
    """, projection=projection)
    assert dict(counts) == {"claims": 1, "facts": 1}


@pytest.fixture
def topic_replay(client, dataset):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud 150 kV"]},
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
    ]}).raise_for_status()
    root = dataset.parents[2]
    folder = root / SCENARIOS[S2] / "teams"
    folder.mkdir(parents=True)

    def message(label, clock, body):
        path = folder / f"{label}.json"
        path.write_text(json.dumps({"channel": "topic", "messages": [{
            "id": label, "createdDateTime": f"2027-02-11T{clock}Z", "body": {"content": body},
        }]}))
        return path

    class Model:
        version = "mvp-topic-replay"

        def estimate(self, messages):
            return Decimal(0)

        def complete(self, messages):
            current = json.loads(messages[1]["content"])["current"]
            candidates = []
            if current["body"] == "It is back in service.":
                candidates.append({"kind": "property", "name": "operating_status", "value": "in_service",
                                   "modality": "asserted", "line": 1, "subject": "Brussels-Sud 150 kV",
                                   "context": [{"source": 1, "line": 1}]})
            return json.dumps(candidates), Decimal(0)

    def read(projection, known_at=None):
        return client.get("/api/facts/station:810.operating_status", params={
            "scenario_id": S2, "projection_id": projection, "valid_at": "2027-02-11T08:42:00Z",
            "known_at": known_at or datetime.now(UTC).isoformat(),
        }).raise_for_status().json()

    def manifest():
        register = root / "audit.json"
        register.write_text(json.dumps({
            "corpus_revision": "a" * 40, "corpus_tree": "b" * 40,
            "files": [{"path": path.relative_to(root).as_posix(), "sha256": sha256(path.read_bytes()).hexdigest(),
                       "detail": {}} for path in sorted(folder.glob("*.json"))],
        }))
        return import_conversations.load_manifest(register)

    message("request", "08:40:00", "Confirm the status of Brussels-Sud 150 kV.")
    message("reply", "08:42:00", "It is back in service.")
    return root, Model(), message, read, manifest


def test_cached_complete_replay_reconciles_fact_after_missing_source(client, topic_replay):
    root, model, message, read, inventory = topic_replay
    switch = message("switch", "08:41:00", "Switching to Pepingen.")
    manifest = inventory()
    capture = root / "complete.jsonl"
    with capture.open("w") as stream:
        clean = _run(client, import_conversations.RecordingModel(model, stream), root, (S2,), manifest=manifest)
    assert clean["status"] == "complete"
    projection = clean["projection_id"]
    clean_view = read(projection)
    assert clean_view["fact"] is None and clean_view["evidence"] == []

    stored = switch.rename(root / "temporarily-missing.json")
    incomplete = _run(client, model, root, (S2,), manifest=manifest)
    assert incomplete["status"] == "incomplete" and incomplete["source_counts"]["missing"] == 1
    during = read(projection)
    assert during["fact"]["value"] == "in_service"
    before_withdrawal = during["knowledge_time"]
    stored.rename(switch)

    restored = _run(client, import_conversations.ReplayModel(capture), root, (S2,), manifest=manifest)
    assert restored["status"] == "complete" and restored["record_counts"] == {"reused": 3}
    after = read(projection)
    assert after["fact"] == clean_view["fact"]
    assert not [item for item in after["evidence"] if item["retracted_at"] is None]
    historical = read(projection, before_withdrawal)
    assert historical["fact"] == during["fact"] and historical["evidence"] == during["evidence"]

    # The automatic withdrawal must allow the alternate cached assertion to
    # project again if that incomplete input is deliberately replayed.
    switch.rename(stored)
    second_gap = _run(client, model, root, (S2,), manifest=manifest)
    assert second_gap["status"] == "incomplete" and second_gap["record_counts"] == {"reused": 2}
    assert read(projection)["fact"]["claim_id"] != during["fact"]["claim_id"]
    stored.rename(switch)
    assert _run(client, import_conversations.ReplayModel(capture), root, (S2,), manifest=manifest)["status"] == "complete"
    assert read(projection)["fact"] is None


def test_explicit_retraction_survives_reinterpretation_of_the_same_assertion(client, topic_replay):
    root, model, message, read, inventory = topic_replay
    first = _run(client, model, root, (S2,), manifest=inventory())
    assert first["status"] == "complete"
    projection = first["projection_id"]
    before = read(projection)
    claim = before["fact"]["claim_id"]
    retracted = client.post(f"/api/claims/{claim}/retract", json={"reason": "source_reinterpreted"})
    assert retracted.raise_for_status().json()["retracted"]
    assert read(projection)["fact"] is None

    message("acknowledgement", "08:40:30", "Thank you.")
    assert _run(client, model, root, (S2,), manifest=inventory())["status"] == "complete"
    after = read(projection)
    assert after["fact"] is None
    evidence, = after["evidence"]
    assert evidence["id"] == claim and evidence["retracted_at"]
    assert read(projection, before["knowledge_time"])["fact"] == before["fact"]
    assert _query("SELECT count(*) AS n FROM claims WHERE projection_id = :p", p=projection) == [{"n": 1}]
    assert _query("SELECT count(*) AS n FROM fact_versions WHERE projection_id = :p", p=projection) == [{"n": 1}]


@pytest.mark.parametrize("wrapped", [False, True])
def test_pepingen_question_blocks_the_same_quote_with_or_without_a_wrap(client, dataset, wrapped):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:1590", "type": "station", "aliases": ["Pepingen"]},
    ]}).raise_for_status()
    source = next(r for r in _sample(S2, "teams/CCC.json") if r.locator == "/messages/17")
    body = source.body.replace("vraagt wanneer ", "vraagt wanneer\n", 1) if wrapped else source.body
    when = source.source_time.isoformat()
    projection, _, submit = _submit_source_records(client, "CCC.json", S2, [
        {"locator": source.locator, "conversation": source.conversation, "body": body, "source_time": when,
         "source_time_text": source.source_time_text, "metadata": source.metadata},
    ])
    quote = "Pepingen terug in dienst is."
    candidate, = submit(0, [{"kind": "property", "modality": "asserted", "subject": "Pepingen",
                            "name": "operating_status", "value": "in_service", "evidence": quote,
                            "line": 2 if wrapped else 1}])
    assert candidate["rejection"] is None and candidate["claim_id"] is None
    assert candidate["interpretation"]["citation"]["quote"] == quote
    response = client.get("/api/facts/station:1590.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": when,
        "known_at": datetime.now(UTC).isoformat(),
    }).raise_for_status().json()
    assert response["fact"] is None


@pytest.mark.parametrize("body,projects", [
    ("VRT asks when power returns. Brussels-Sud 150 kV is in service.", True),
    ("When will power return? Brussels-Sud 150 kV is in service.", True),
    ("Brussels-Sud 150 kV is in service. VRT asks when power returns.", True),
    ("VRT asks when power returns.\nBrussels-Sud 150 kV is in service.", True),
    ("VRT asks when Brussels-Sud 150 kV is in service.", False),
    ("VRT asks when power returns, Brussels-Sud 150 kV is in service.", False),
])
def test_status_is_grounded_in_the_assertion_containing_the_exact_citation(client, dataset, body, projects):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:810", "type": "station", "aliases": ["Brussels-Sud 150 kV"]},
    ]}).raise_for_status()
    report_time = "2027-02-11T08:41:00Z"
    projection, _, submit = _submit_source_records(client, "question.json", S2, [
        {"locator": "/messages/0", "conversation": "question", "body": body,
         "source_time": report_time, "source_time_text": report_time, "metadata": {}},
    ])
    quote = "Brussels-Sud 150 kV is in service."
    line = next(index for index, value in enumerate(body.splitlines(), 1) if quote in value)
    candidate, = submit(0, [{
        "kind": "property", "subject": "Brussels-Sud 150 kV", "name": "operating_status",
        "value": "in_service", "modality": "asserted", "line": line, "evidence": quote,
    }])
    assert candidate["rejection"] is None
    assert candidate["interpretation"]["citation"]["quote"] == quote
    assert bool(candidate["claim_id"]) is projects
    response = client.get("/api/facts/station:810.operating_status", params={
        "scenario_id": S2, "projection_id": projection, "valid_at": report_time,
        "known_at": datetime.now(UTC).isoformat(),
    }).raise_for_status().json()
    assert bool(response["fact"]) is projects


def test_s1_camera_report_does_not_project_interruption(client, dataset):
    station, circuit = "station:411", "circuit:389-411-2"
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": station, "type": "station", "aliases": ["Balen-Noord"]},
        {"id": circuit, "type": "circuit", "aliases": ["150.158"]},
    ]}).raise_for_status()
    records = {record.locator: record for record in _sample(S1, "teams/General.json")}
    locators = ("/messages/24", "/messages/26", "/messages/52")
    projection, _, submit = _submit_source_records(client, "General.json", S1, [
        {"locator": record.locator, "conversation": record.conversation, "body": record.body,
         "metadata": record.metadata, "source_time": record.source_time.isoformat(),
         "source_time_text": record.source_time_text}
        for record in (records[locator] for locator in locators)
    ])

    def candidate(subject, name, value, modality="asserted"):
        return {"kind": "property", "subject": subject, "name": name, "value": value,
                "line": 1, "modality": modality}

    def fact(asset, property_name, valid_at, known_at=None):
        return client.get(f"/api/facts/{asset}.{property_name}", params={
            "scenario_id": S1, "projection_id": projection, "valid_at": valid_at,
            "known_at": known_at or datetime.now(UTC).isoformat(),
        }).raise_for_status().json()["fact"]

    unsupported, = submit(0, [candidate("Balen-Noord", "incident_event", "service_interruption", "observed")])
    assert unsupported["rejection"] is None and unsupported["claim_id"] is None
    assert unsupported["interpretation"]["citation"]["quote"] == records[locators[0]].body
    assert unsupported["interpretation"]["projection_reason"] == "enum_value_not_supported"
    assert fact(station, "incident_event", "2027-01-19T15:15:00Z") is None

    outage, circuit_outage = submit(1, [
        candidate("Balen-Noord", "operating_status", "out_of_service"),
        candidate("150.158", "operating_status", "out_of_service"),
    ])
    assert outage["claim_id"] and circuit_outage["claim_id"]
    assert fact(station, "operating_status", "2027-01-19T15:24:59Z") is None
    assert fact(station, "operating_status", "2027-01-19T15:25:00Z", "2000-01-01T00:00:00Z") is None
    assert fact(station, "operating_status", "2027-01-19T15:25:00Z")["value"] == "out_of_service"
    assert fact(circuit, "operating_status", "2027-01-19T15:25:00Z")["value"] == "out_of_service"
    assert fact(station, "incident_event", "2027-01-19T15:25:00Z") is None

    restored, = submit(2, [candidate("150.158", "operating_status", "in_service", "observed")])
    assert restored["claim_id"]
    assert fact(circuit, "operating_status", "2027-01-19T17:53:00Z")["value"] == "in_service"


def test_numbered_circuit_trip_and_terminal_outage_keep_their_asset_scope(client, monkeypatch):
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    profile = (DATA.parent / "ontology" / "grid-v1.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    circuit_ids = {"220.142": "circuit:243-328", "220.143": "circuit:243-328-2", "380.141": "circuit:1234-1423",
                   "380.345": "circuit:301-318", "380.346": "circuit:301-318-2"}
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": identifier, "type": "circuit", "aliases": [alias]} for alias, identifier in circuit_ids.items()
    ] + [{"id": "station:route", "type": "station", "aliases": ["Nevele-Waarschoot"]}]}).raise_for_status()
    locators = ("/messages/12", "/messages/18", "/messages/28")
    records = {record.locator: record for record in _sample(S1, "teams/General.json")}
    selected = [{"locator": record.locator, "conversation": record.conversation, "body": record.body,
                 "metadata": record.metadata, "source_time": record.source_time.isoformat(),
                 "source_time_text": record.source_time_text} for record in (records[loc] for loc in locators)]
    selected += [
        {**selected[-1], "locator": "synthetic/other-asset", "source_time": "2027-01-19T15:00:00Z",
         "body": "!380.141 Nevele-Waarschoot uit, 220.142 is in service."},
        {**selected[-1], "locator": "synthetic/nonterminal", "source_time": "2027-01-19T15:01:00Z",
         "body": "!380.141 Nevele-Waarschoot uit de veiligheidszone."},
    ]
    projection, _, submit = _submit_source_records(client, "General.json", S1, selected)

    def outage(subject, value="out_of_service"):
        return {"kind": "property", "subject": subject, "name": "operating_status", "value": value,
                "line": 1, "modality": "observed"}

    first, second = submit(0, [outage("220.142"), outage("220.143")])
    direct, route = submit(1, [outage("380.141"), outage("Nevele-Waarschoot")])
    trip, parallel = submit(2, [outage("380.345 Huy-Trois-Ponts"), outage("380.346", "in_service")], context_indexes=[])
    unrelated, still_in_service = submit(3, [outage("220.142"), outage("220.142", "in_service")], context_indexes=[])
    nonterminal, = submit(4, [outage("380.141")], context_indexes=[])
    assert all(row["claim_id"] for row in (first, second, direct, still_in_service, trip, parallel))
    assert trip["interpretation"]["resolved_subject_id"] == circuit_ids["380.345"]
    assert parallel["interpretation"]["resolved_subject_id"] == circuit_ids["380.346"]
    for row in (route, unrelated, nonterminal):
        assert row["claim_id"] is None
        assert row["interpretation"]["projection_reason"] == "enum_value_not_supported"
    for alias, valid_at in [("220.142", "2027-01-19T14:13:00Z"), ("220.143", "2027-01-19T14:13:00Z"),
                            ("380.141", "2027-01-19T14:51:00Z")]:
        response = client.get(f"/api/facts/{circuit_ids[alias]}.operating_status", params={
            "scenario_id": S1, "projection_id": projection, "valid_at": valid_at,
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()
        assert response["fact"]["value"] == "out_of_service"


def test_icing_source_requires_observed_frozen_equipment_at_the_named_voltage(client, dataset):
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": "station:328", "type": "station", "aliases": ["Bastogne 220 kV"]},
        {"id": "station:327", "type": "station", "aliases": ["Bastogne 380 kV"]},
    ]}).raise_for_status()
    record = next(record for record in _sample(S1, "teams/General.json") if record.locator == "/messages/14")
    original = {"locator": record.locator, "conversation": record.conversation, "body": record.body,
                "metadata": record.metadata, "source_time": record.source_time.isoformat(),
                "source_time_text": record.source_time_text}
    controls = (
        ("wrong-voltage", record.body + " Bastogne 380 kV en service."),
        ("negated", "Bastogne 220 kV: pas de sectionneurs gelés."),
        ("question", "Bastogne 220 kV: sectionneurs gelés ?"),
    )
    projection, _, submit = _submit_source_records(client, "General.json", S1, [original, *[
        {**original, "locator": f"synthetic/{case}", "source_time": f"2027-01-19T14:{minute}:00Z", "body": body}
        for minute, (case, body) in enumerate(controls, 27)
    ]])

    def icing(subject):
        return {"kind": "property", "subject": subject, "name": "incident_event", "value": "icing",
                "line": 1, "modality": "observed"}

    observed, = submit(0, [icing("Bastogne 220 kV")])
    assert observed["claim_id"] and observed["interpretation"]["citation"]["locator"] == record.locator
    for index, subject in ((1, "Bastogne 380 kV"), (2, "Bastogne 220 kV"), (3, "Bastogne 220 kV")):
        not_supported, = submit(index, [icing(subject)])
        assert not_supported["claim_id"] is None
        assert not_supported["interpretation"]["projection_reason"] == "enum_value_not_supported"
    for identifier, expected in (("station:328", "icing"), ("station:327", None)):
        result = client.get(f"/api/facts/{identifier}.incident_event", params={
            "scenario_id": S1, "projection_id": projection, "valid_at": "2027-01-19T14:29:00Z",
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()
        assert (result["fact"] or {}).get("value") == expected
        if expected:
            evidence, = result["evidence"]
            assert evidence["provenance"]["citation"]["locator"] == record.locator


@pytest.mark.parametrize(("channel", "label"), [("email", "Email"), ("whatsapp", "WhatsApp")])
def test_incident_projection_uses_authorized_occurrences_and_exercise_time(client, dataset, channel, label):
    authorized = "michiel.de.smet@elia.example"
    client.post("/api/reference-records", json={"config_version": "grid-v1", "records": [
        {"id": f"contact:{authorized}", "type": "contact", "name": "Shift operator",
         "aliases": ["Shift operator", authorized], "rosters": {S1: {}}},
        {"id": "contact:infrastructure@example.test", "type": "contact", "name": "Inès Lead",
         "role": "CCI lead (Infrastructure)", "rosters": {S1: {"crisis_cell": "CCI"}}},
    ]}).raise_for_status()

    def record(index, body, who, **metadata):
        return {"locator": f"/messages/{index}", "conversation": "Operations", "body": body,
                "source_time": f"2027-01-19T13:0{index}:00Z", "source_time_text": None,
                "metadata": {"attribution": {"sender": who}, **metadata}}

    original = [
        record(0, "220.142 is out_of_service.", "Field observer"),
        record(1, "14:01: 220.142 failed. Equipment incident opened.", authorized),
        record(2, "220.142 restored at 14:01:30.", authorized),
        record(3, "14:03: 220.142 equipment incident closed.", authorized, snapshot=True),
        record(4, "14:04: 220.142 equipment incident closed.", authorized),
    ]
    projection, ids, submit = _submit_source_records(client, "incidents.json", S1, original,
                                                    channel=channel, with_context=False)
    for index, row in enumerate(original):
        if index in {0, 2}:
            proposal = {"kind": "property", "name": "operating_status",
                        "value": "out_of_service" if index == 0 else "in_service"}
        else:
            proposal = {"kind": "occurrence", "name": "equipment_failure",
                        "occurrence_state": "open" if index == 1 else "closed"}
        candidates = [{**proposal, "modality": "asserted", "subject": "220.142", "evidence": row["body"]}]
        if index in {1, 3, 4}:
            candidates[0]["time_text"] = f"14:0{index}"
        if index == 2:
            candidates[0]["time_text"] = "14:01:30"
            candidates.append({"kind": "occurrence", "name": "service_restoration",
                               "modality": "observed", "subject": "220.142",
                               "occurrence_state": "closed", "evidence": row["body"], "time_text": "14:01:30"})
        assert all(result["rejection"] is None for result in submit(index, candidates))

    def snapshot(at):
        return client.get("/api/incidents", headers=AUTH, params={
            "scenario_id": S1, "projection_id": projection, "valid_at": f"2027-01-19T13:0{at}:00Z",
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()

    assert client.get("/api/incidents", params={"scenario_id": S1, "projection_id": projection}).status_code == 401
    assert not snapshot(0)["incidents"]
    at_open = snapshot(1)
    assert len(at_open["incidents"]) == 1, at_open["decisions"]
    opened, = at_open["incidents"]
    assert opened["trigger"]["evidence"]["record_id"] == ids[1]
    assert opened["title"] == "Circuit 220.142 outage"
    assert [(marker["at"], marker["state"]) for marker in opened["phase_markers"]] == [
        ("2027-01-19T13:01:00Z", "out"),
    ]
    still_open, = snapshot(3)["incidents"]
    assert still_open["id"] == opened["id"] and still_open["closure"] is None
    assert still_open["title"] == opened["title"] and still_open["closed_at"] is None
    assert [marker["state"] for marker in still_open["phase_markers"]] == ["out", "restored"]
    recovery = still_open["phase_markers"][-1]
    assert recovery["at"] == "2027-01-19T13:01:30Z" and recovery["available_at"] == "2027-01-19T13:02:00Z"
    assert recovery["source"]["record_id"] == ids[2]
    assert recovery["text"] == "Circuit 220.142 returned to service."
    closed, = snapshot(4)["incidents"]
    assert closed["id"] == opened["id"] and closed["closure"]["evidence"]["record_id"] == ids[4]
    assert closed["closed_at"] == "2027-01-19T13:04:00Z"
    assert closed["phase_markers"] == still_open["phase_markers"]

    params = {"scenario_id": S1, "projection_id": projection, "valid_at": "2027-01-19T13:02:00Z",
              "known_at": datetime.now(UTC).isoformat()}
    assert client.get("/api/incidents", headers={"Accept": "application/pdf"}, params=params).status_code == 401
    pdf = client.get("/api/incidents", headers={**AUTH, "Accept": "application/pdf"}, params=params).raise_for_status()
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["content-disposition"] == 'attachment; filename="SITREP.pdf"'
    assert pdf.headers["cache-control"] == "no-store"
    for report_type in ("sitrep", "c-trap"):
        same_report = client.get("/api/incidents", headers={**AUTH, "Accept": "application/pdf"},
                                 params={**params, "report_type": report_type}).raise_for_status()
        assert same_report.headers["content-disposition"] == pdf.headers["content-disposition"]
        assert same_report.content == pdf.content
    document = PdfReader(BytesIO(pdf.content))
    assert document.metadata.title == "Situation Report (SITREP) - draft"
    text = "\n".join(page.extract_text() for page in document.pages)
    assert "Situation Report (SITREP) - draft" in text
    assert "Inès Lead" in text
    assert "Circuit 220.142 returned to service." in text
    assert f"Source: {label} | Reporter: Shift operator" in text
    assert "incidents.json" not in text
    assert "/messages/" not in text
    assert "No closure recorded" in text
    assert "equipment incident closed" not in text

    handover_params = {**params, "report_type": "shift-handover"}
    assert client.get("/api/incidents", headers={"Accept": "application/pdf"}, params=handover_params).status_code == 401
    handover = client.get("/api/incidents", headers={**AUTH, "Accept": "application/pdf"},
                          params=handover_params).raise_for_status()
    assert handover.headers["content-disposition"] == 'attachment; filename="shift-handover-report.pdf"'
    text = "\n".join(page.extract_text() for page in PdfReader(BytesIO(handover.content)).pages)
    assert "Shift handover report - draft" in text
    assert "Open incidents" in text
    assert "Circuit 220.142 returned to service." in text
    assert "Actions to carry over" in text
    assert f"Source: {label} | Reporter: Shift operator" in text
    assert "incidents.json" not in text
    assert "/messages/" not in text
    assert "No grid incident closures recorded" in text

    handover_params["valid_at"] = "2027-01-19T13:04:00Z"
    handover = client.get("/api/incidents", headers={**AUTH, "Accept": "application/pdf"},
                          params=handover_params).raise_for_status()
    text = "\n".join(page.extract_text() for page in PdfReader(BytesIO(handover.content)).pages)
    assert "No open grid incidents" in text
    assert "Recorded closures" in text
    assert "Circuit 220.142 outage |" in text


def test_confirmed_workbook_restoration_projects_both_reported_asset_statuses(client, dataset):
    profile = (DATA.parent / "ontology" / "grid-v3.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    assets = {"circuit:389-411-2", "station:389", "station:411"}
    references = [row for row in grid_dataset._grid_records(grid_dataset._reference_inputs(DATA))
                  if row["id"] in assets]
    client.post("/api/reference-records", json={"config_version": "grid-v3", "records": references}).raise_for_status()

    relative = "logging/Crisis_Logging_SYN-2027-S1.xlsx"
    source = DATA / SCENARIOS[S1] / relative
    recovered, = (record for record in _sample(S1, relative) if record.locator == "'Kempen 150.157-158'!14:14")
    projection, _, submit = _submit_source_records(
        client, source.name, S1, [asdict(recovered)], channel="logging", with_context=False,
        version="grid-v3", source_digest=sha256(source.read_bytes()).hexdigest(),
    )
    submit(0, [{"kind": "occurrence", "name": "service_restoration", "occurrence_state": "closed",
                "modality": "observed", "line": 1}])
    for asset in ("circuit:389-411-2", "station:411"):
        def at(valid_at):
            return client.get("/api/facts", params={
                "scenario_id": S1, "projection_id": projection, "valid_at": valid_at,
                "known_at": datetime.now(UTC).isoformat(), "fact_key": f"{asset}.operating_status",
            }).raise_for_status().json()

        assert at("2027-01-19T17:51:59Z")["fact"] is None
        when_reported = at("2027-01-19T17:52:00Z")
        assert when_reported["fact"]["value"] == "in_service"
        evidence, = when_reported["evidence"]
        assert "Balen-Noord onder spanning" in evidence["provenance"]["citation"]["quote"]


def test_site_diagram_replays_cited_bastogne_conditions_without_inventing_connections(client, dataset):
    version = "grid-v3"
    client.post("/api/configurations", json={"yaml": (DATA.parent / "ontology" / f"{version}.yaml").read_text()}).raise_for_status()
    grid = grid_dataset._reference_inputs(DATA)
    asset_ids = {"station:327", "station:328", "station:1160", "circuit:327-328"}
    references = [row for row in grid_dataset._grid_records(grid) if row["id"] in asset_ids]
    client.post("/api/reference-records", json={"config_version": version, "records": references}).raise_for_status()
    workbook = "Crisis_Logging_SYN-2027-S1.xlsx"
    relative = f"logging/{workbook}"
    locators = {"'SUD Bastogne 220 kV'!2:2", "'SUD Bastogne 220 kV'!8:8", "'SUD Bastogne 220 kV'!10:10"}
    workbook_records = _sample(S1, relative)
    records = [asdict(record) for record in workbook_records if record.locator in locators]
    action = next(record for record in workbook_records if record.locator == "'ACTIES'!19:19")
    records.append(asdict(action))
    assert len(records) == 4
    projection, ids, submit = _submit_source_records(
        client, workbook, S1, records, channel="logging", with_context=False, version=version,
        source_digest=sha256((DATA / SCENARIOS[S1] / relative).read_bytes()).hexdigest(),
    )
    condition = {"kind": "equipment", "modality": "observed", "line": 1,
                 "subject": "Bastogne 220 kV", "component": "sectionneurs"}
    frozen, = submit(0, [{**condition, "name": "equipment_restricted", "value": "sectionneurs gelés"}])
    assert frozen["rejection"] is None and frozen["claim_id"] is None
    portable, = submit(1, [
        {**condition, "name": "equipment_in_service", "component": "canons à chaleur des pompiers",
         "value": "canons à chaleur des pompiers arrivés et en service"},
    ])
    assert portable["rejection"]
    ready, invented, forecast = submit(2, [
        {**condition, "name": "equipment_ready", "value": "sectionneurs dégelés"},
        {**condition, "name": "equipment_ready", "value": "manoeuvres possibles"},
        {**condition, "name": "equipment_ready", "value": "sectionneurs dégelés", "modality": "forecast"},
    ])
    assert ready["rejection"] is None and invented["rejection"] and forecast["rejection"]
    submit(3, [])

    def snapshot(at):
        response = client.get("/api/incidents", headers=AUTH, params={
            "scenario_id": S1, "projection_id": projection, "valid_at": at,
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()
        case, = response["incidents"]
        nodes = {node["id"]: node for group in case["site"]["groups"] for node in group["nodes"]}
        return case, nodes, response

    case, before, earlier = snapshot("2027-01-19T17:19:00Z")
    assert case["title"] == "Bastogne 220 kV operating restriction"
    assert set(before) == asset_ids - {"station:1160"}
    assert case["site"]["links"] == [["station:327", "circuit:327-328"], ["circuit:327-328", "station:328"]]
    assert before["station:327"]["states"] == before["circuit:327-328"]["states"] == []
    assert [state["state"] for state in before["station:328"]["states"]] == ["atRisk"]
    _, after, later = snapshot("2027-01-19T17:20:00Z")
    status = after["station:328"]["states"][-1]
    assert (status["state"], status["at"], status["available_at"]) == (
        "underControl", "2027-01-19T17:20:00Z", "2027-01-19T17:20:00Z",
    )
    assert status["component_type"] == "disconnector"
    assert status["source"]["locator"] == "'SUD Bastogne 220 kV'!D10"
    assert ids[2] == status["source"]["record_id"]
    assert ids[2] not in earlier["relevance_by_record_id"]
    assert later["relevance_by_record_id"][ids[2]]["status"] == "pending"
    [visible_action] = later["unassigned_actions"]
    assert visible_action["status_history"][0]["source"]["record_id"] == ids[3]
    assert later["relevance_by_record_id"][ids[3]]["status"] == "pending"

    handover = client.get("/api/incidents", headers={**AUTH, "Accept": "application/pdf"}, params={
        "scenario_id": S1, "projection_id": projection, "valid_at": "2027-01-19T17:20:00Z",
        "known_at": datetime.now(UTC).isoformat(), "report_type": "shift-handover",
    }).raise_for_status()
    text = "\n".join(page.extract_text() for page in PdfReader(BytesIO(handover.content)).pages)
    assert "Bastogne 220 kV operating restriction" in text
    assert workbook not in text
    assert "'SUD Bastogne 220 kV'!" not in text
    assert "Reporter:" not in text


def test_incident_people_use_linked_report_time_and_cited_personnel_updates(client, dataset):
    version = "grid-v3"
    profile = (DATA.parent / "ontology" / f"{version}.yaml").read_text()
    client.post("/api/configurations", json={"yaml": profile}).raise_for_status()
    inputs = grid_dataset._reference_inputs(DATA)
    contacts = {"Maxime Gillet", "Amélie Masson", "Koenraad Verbist", "Cpt. Marc Thiry", "Julien Lambotte"}
    references = [
        *(row for row in grid_dataset._grid_records(inputs) if row["id"] in {"station:327", "station:328"}),
        *(row for row in grid_dataset._roster_records(inputs) if row.get("name") in contacts),
    ]
    client.post("/api/reference-records", json={"config_version": version, "records": references}).raise_for_status()

    def register(relative, locators):
        channel, filename = relative.split("/", 1)
        records = [asdict(record) for record in _sample(S1, relative) if record.locator in locators]
        assert len(records) == len(locators)
        for record in records:
            if record["source_time"] is not None:
                record["source_time"] = record["source_time"].isoformat()
        return _submit_source_records(
            client, filename, S1, records, channel=channel, with_context=False, version=version,
            source_digest=sha256((DATA / SCENARIOS[S1] / relative).read_bytes()).hexdigest(),
        )

    projection, _, workbook = register("logging/Crisis_Logging_SYN-2027-S1.xlsx", {"'SUD Bastogne 220 kV'!2:2"})
    assert workbook(0, [{"kind": "occurrence", "name": "operating_restriction", "modality": "asserted",
                         "occurrence_state": "open", "line": 1}])[0]["rejection"] is None
    _, _, chat = register("whatsapp/WhatsApp Chat - CC Sud terrain.txt", {"L3", "L4", "L5"})
    chat(0, [])
    chat(1, [])
    update = {"kind": "personnel", "name": "personnel_update", "modality": "observed",
              "subject": "Bastogne", "line": 1, "on_site": True}
    _, _, teams = register("teams/General.json", {"/messages/14"})
    unnamed, = teams(0, [{**update, "subject": "Bastogne 220 kV", "value": "Technicien en route", "on_site": False}])
    assert unnamed["rejection"]
    arrived, invented = chat(2, [
        {**update, "value": "Arrivé Bastogne.", "person": "Maxime Gillet"},
        {**update, "value": "Arrivé Bastogne.", "person": "Amélie Masson"},
    ])
    assert arrived["rejection"] is None and invented["rejection"]
    relative = "email/1636_EXERCISE_Request_heat_guns_substation_Ba.eml"
    _, _, email = register(relative, {"mime:1"})
    report, = _sample(S1, relative)
    clause = "Our technician on site is Maxime Gillet"
    line = next(index for index, text in enumerate(report.body.splitlines(), 1) if clause in text)
    named, = email(0, [{**update, "modality": "asserted", "subject": "Bastogne 220 kV", "line": line,
                       "value": clause, "person": "Maxime Gillet", "assignment": clause}])
    assert named["rejection"] is None

    def people(at):
        response = client.get("/api/incidents", headers=AUTH, params={
            "scenario_id": S1, "projection_id": projection, "valid_at": f"2027-01-19T{at}:00+01:00",
            "known_at": datetime.now(UTC).isoformat(),
        }).raise_for_status().json()
        case, = response["incidents"]
        for person in case["people"]:
            citations = [person["first_seen_source"], *(
                event["source"] for event in (*person["assignments"], *person["presence_history"])
            )]
            for citation in citations:
                assert response["relevance_by_record_id"][citation["record_id"]]["status"] == "pending"
        return {person["name"]: person for person in case["people"]}

    before = people("16:02")
    assert set(before) == {"Amélie Masson", "Julien Lambotte"}
    assert before["Julien Lambotte"]["on_site"] is None
    arrival = people("16:03")["Maxime Gillet"]
    assert arrival["first_seen_at"] == "2027-01-19T15:03:00Z"
    assert arrival["first_seen_source"]["locator"] == "L5" and arrival["on_site"] is True
    assert arrival["assignments"] == []
    confirmed = people("16:36")
    assert "Cpt. Marc Thiry" not in confirmed and confirmed["Koenraad Verbist"]["on_site"] is None
    technician = confirmed["Maxime Gillet"]
    assert technician["role"] == "Substation technician Bastogne"
    assert technician["first_seen_at"] == arrival["first_seen_at"]
    assignment, = technician["assignments"]
    assert assignment["at"] == "2027-01-19T15:36:00Z" and assignment["text"] == clause
