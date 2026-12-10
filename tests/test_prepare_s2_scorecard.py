"""Private S2 review packet custody and proposal scope."""

from collections import Counter
from decimal import Decimal
from hashlib import sha256
import json
import stat
from types import SimpleNamespace

import pytest

from backend.import_replay import ExtractionAttempt, RecordingModel
from backend.prepare_s2_scorecard import _DEFAULT_LABELS, main, prepare_s2_scorecard


_SCENARIO = "SYN-2027-S2"


@pytest.fixture
def fixture(tmp_path):
    labels = json.loads(_DEFAULT_LABELS.read_text())
    reports = {}
    captured = []
    raw_occurrence = {
        "kind": "occurrence", "line": 1, "name": "restoration", "qualifier": None,
        "observations": [{"name": "operating_status", "value": "in_service"}, False],
    }
    for case in labels["cases"]:
        if case["scenario"] != _SCENARIO:
            continue
        for evidence in case["evidence"]:
            path = evidence["path"]
            row = reports.setdefault(path, {
                "path": path, "sha256": evidence["artifact_sha256"], "scenario_id": _SCENARIO,
                "status": "parsed", "records": [],
            })
            locator = evidence["locator"]
            record_id = sha256(f"{path}:{locator}".encode()).hexdigest()
            current = {"record_id": record_id, "locator": locator, "lines": [evidence["span"]]}
            preceding = [{"record_id": "context-marker"}]
            candidates = ([raw_occurrence] if case["id"] == "S2-01" and locator.endswith("/36")
                          else [False] if case["id"] == "S2-01" and locator.endswith("/24")
                          else [raw_occurrence] if case["id"] == "S2-05" else [])
            output = json.dumps({"candidates": candidates}, indent=1) + "\n"
            record = {"record_id": record_id, "locator": locator,
                      "status": "accepted" if candidates else "zero_claims", "candidate_count": len(candidates)}
            if case["id"] == "S2-05":
                record["unavailable"] = [{"reference": "NL/FR"}]
            row["records"].append(record)
            tool_name = "propose_document_evidence" if case["id"] == "S2-05" else "propose_evidence"
            captured.append((current, preceding, tool_name, output))
    capture_path = tmp_path / "capture.jsonl"
    with capture_path.open("w") as stream:
        writer = RecordingModel(SimpleNamespace(version="offline-fixture", forced_tool=True), stream)
        for current, preceding, tool_name, output in captured:
            writer.record_attempt(
                [{"role": "system", "content": "offline"},
                 {"role": "user", "content": json.dumps({"current": current, "preceding": preceding})}],
                ExtractionAttempt(output=output, charge=Decimal(0)),
                tool={"type": "function", "function": {"name": tool_name, "parameters": {}}},
            )
    run = {"scenario_ids": [_SCENARIO], "dataset_id": "elia-exercise", "config_version": "grid-v1",
           "model_version": "offline-fixture", "run_id": "run", "projection_id": "projection",
           "corpus_revision": "revision", "corpus_tree": "tree", "files": list(reports.values())}
    return capture_path, run, raw_occurrence


def test_prepares_all_case_scopes_without_scoring(fixture):
    capture, report, raw_occurrence = fixture
    packet = prepare_s2_scorecard(capture, report)
    assert packet["capture_sha256"] == sha256(capture.read_bytes()).hexdigest()
    cases = packet["cases"]
    assert Counter(case["split"] for case in cases) == {"iteration": 6, "held_out": 2}
    assert Counter(record["scope"] for case in cases for record in case["records"]) == {
        "scored": 11, "context_only": 2, "missing_payload": 1,
    }
    assert sum(len(case["expected_proposals"]) for case in cases) == 13
    assert sum(len(case["fact_checks"]) for case in cases) == 6
    context, _, _, restoration = cases[0]["records"]
    assert context["proposals"][0]["units"] == [{"id": "S2-01-R1-P1-U1", "candidate": False}]
    proposal, = restoration["proposals"]
    assert proposal["candidate"] == raw_occurrence and proposal["ordinal"] == 0
    assert proposal["units"] == [
        {"id": "S2-01-R4-P1-U1", "candidate": {"kind": "occurrence", "line": 1, "name": "restoration"}},
        {"id": "S2-01-R4-P1-U2",
         "candidate": {"kind": "property", "line": 1, "name": "operating_status", "value": "in_service"}},
        {"id": "S2-01-R4-P1-U3", "candidate": None},
    ]
    assert restoration["preceding"] == [{"record_id": "context-marker"}]
    assert json.loads(restoration["raw_output"])["candidates"] == [raw_occurrence]
    assert restoration["output_sha256"] == sha256(restoration["raw_output"].encode()).hexdigest()
    assert cases[0]["expected_proposals"][1]["record_id"] == restoration["record_id"]
    assert cases[0]["fact_checks"][0]["id"] == "S2-01-F1"
    email, = cases[4]["records"]
    assert email["receipt"]["unavailable"] == [{"reference": "NL/FR"}]
    assert email["proposals"][0]["units"] == [{"id": "S2-05-R1-P1-U1", "candidate": raw_occurrence}]


@pytest.mark.parametrize("damage", ["digest", "duplicate", "without_receipt"])
def test_refuses_unmatched_reviewed_sources(fixture, damage):
    capture, report, _ = fixture
    file = report["files"][0]
    if damage == "digest":
        file["sha256"] = "0" * 64
    elif damage == "duplicate":
        file["records"].append(file["records"][0])
    else:
        file["records"][0]["status"] = "reused"
    with pytest.raises(ValueError, match="reviewed|Reviewed"):
        prepare_s2_scorecard(capture, report)


def test_refuses_capture_missing_an_expected_record(fixture):
    capture, report, _ = fixture
    lines = capture.read_text().splitlines()
    capture.write_text("\n".join(lines[:-1]) + "\n")
    with pytest.raises(ValueError, match="Capture lacks"):
        prepare_s2_scorecard(capture, report)


def test_cli_writes_new_private_file_only(fixture, tmp_path, monkeypatch, capsys):
    capture, report, _ = fixture
    report_path = tmp_path / "report.json"
    report_path.write_text(json.dumps(report))
    out = tmp_path / "scorecard.json"
    arguments = ["prepare_s2_scorecard", "--capture", str(capture), "--run-report", str(report_path),
                 "--output", str(out)]
    monkeypatch.setattr("sys.argv", arguments)
    main()
    assert capsys.readouterr().out == ""
    assert stat.S_IMODE(out.stat().st_mode) == 0o600
    original = out.read_bytes()
    with pytest.raises(SystemExit) as exc:
        main()
    assert exc.value.code == 2 and out.read_bytes() == original
    assert "write a new private scorecard" in capsys.readouterr().err

    original_dataset = tmp_path / "1_dataset_for_teams"
    original_dataset.mkdir()
    target = original_dataset / "forbidden.json"
    link = tmp_path / "alternate"
    link.symlink_to(original_dataset, target_is_directory=True)
    for destination in (target, link / target.name):
        monkeypatch.setattr("sys.argv", [*arguments[:-1], str(destination)])
        with pytest.raises(SystemExit) as exc:
            main()
        assert exc.value.code == 2
        assert "outside the original dataset" in capsys.readouterr().err
    assert list(original_dataset.iterdir()) == []

    unused_target = tmp_path / "never-created.json"
    dangling = tmp_path / "dangling.json"
    dangling.symlink_to(unused_target)
    monkeypatch.setattr("sys.argv", [*arguments[:-1], str(dangling)])
    with pytest.raises(SystemExit) as exc:
        main()
    assert exc.value.code == 2 and dangling.is_symlink() and not unused_target.exists()
    assert "write a new private scorecard" in capsys.readouterr().err


def test_cli_error_does_not_dump_private_input(fixture, tmp_path, monkeypatch, capsys):
    capture, report, _ = fixture
    report_path = tmp_path / "report.json"
    report_path.write_text(json.dumps(report))
    capture.write_text('{"private": "do not log this"}\n')
    out = tmp_path / "scorecard.json"
    monkeypatch.setattr("sys.argv", [
        "prepare_s2_scorecard", "--capture", str(capture), "--run-report", str(report_path),
        "--output", str(out),
    ])
    with pytest.raises(SystemExit) as exc:
        main()
    assert exc.value.code == 2 and not out.exists()
    assert "do not log this" not in capsys.readouterr().err
