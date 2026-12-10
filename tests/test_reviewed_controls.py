"""Run hand-authored controls through the native importer, API and PostgreSQL."""

import json
import subprocess
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from shutil import copyfile

import pytest

from backend.app import import_evidence, import_model
from backend.app.import_tool import DOCUMENT_TOOL, FULL_MODEL, PROVIDER
from backend.import_conversations import run_import
from backend.import_dataset import DATASET_ID, DEFAULT_ROOT, SCENARIOS, CorpusManifest
from backend.import_replay import RecordingModel, ReplayModel
from test_conversational_import import AUTH, _query


_LABELS = json.loads(Path(__file__).with_name("reviewed-extraction-cases.json").read_text(encoding="utf-8"))
_SUBJECTS = {
    "station:411": "Balen-Noord",
    "circuit:243-328": "220.142",
    "circuit:243-328-2": "220.143",
    "circuit:1234-1423": "380.141",
    "station:328": "Bastogne 220 kV",
    "station:810": "Brussels-Sud",
    "station:303": "Courcelles",
    "station:1590": "Pepingen",
    "circuit:214-841": "380.231",
    "station:190": "Zwijndrecht-Kanaal",
}
_EXPLICIT_CLOCKS = {
    ("S1-04", "/messages/51"): "18h48",
    ("S2-01", "/messages/27"): "09u40",
    ("S2-01", "/messages/36"): "09u40",
    ("S2-02", "/messages/18"): "08h31",
    ("S3-08", "/messages/31"): "14:55",
}
_REPLAY_CASES = {"S1-01", "S2-01", "S3-02"}
_TIME_BASIS = {"source": "inferred_source", "explicit": "inferred_date",
               "explicit_planned": "inferred_date", "unknown": "unknown", "imprecise": "imprecise"}

# Attempted false positives must reach the validator. Missing-payload controls
# have no supported payload to propose from, so the provider emits nothing.
_FALSE_POSITIVES = {
    ("S1-01", "/messages/24"): ("Balen-Noord", "incident_event", "service_interruption"),
    ("S2-01", "/messages/27"): ("Brussels-Sud", "operating_status", "in_service"),
    ("S2-06", "/messages/17"): ("380.231", "operating_status", "in_service"),
}


def _selection(current, evidence):
    for clause in current.get("clauses", []):
        if evidence["span"] in clause["text"]:
            return {"span": clause["span"]}
    lines = current.get("lines")
    if lines is None:
        lines = [{"line_id": i, "text": line}
                 for i, line in enumerate(current["body"].split("\n"), 1)]
    for line in lines:
        if evidence["span"] in line["text"]:
            return {"line": line["line_id"]}
    return None


def _wire_candidate(proposal, selector, case_id, tool):
    narrow = tool["function"]["name"] == DOCUMENT_TOOL
    kind = proposal["kind"]
    item = tool["function"]["parameters"]["properties"]["candidates"]["items"]
    choices = item.get("anyOf", [item])
    form = next(form for form in choices if kind in form["properties"]["kind"]["enum"]
                and all(key in form["properties"] for key in selector)
                and all(not values.get("enum") or value in values["enum"]
                        for key, value in selector.items() if (values := form["properties"][key])))
    fields = dict.fromkeys(form["required"])
    value = proposal["value"]
    name = proposal["name"]
    if narrow and name not in form["properties"]["name"].get("enum", [name]):
        name = "occurrence_report" if kind == "occurrence" else "source_report"
    if kind == "property" and name == "interrupted_load_mw":
        value = int(value)
    fields.update(selector, kind=kind, modality=proposal["modality"], name=name, value=value)
    if "subject" in fields and (subject := _SUBJECTS.get(proposal["asset_id"])):
        fields["subject"] = subject
    if "time_text" in fields:
        fields["time_text"] = proposal.get("reported_clock")
        if proposal["time_basis"].startswith("explicit"):
            fields["time_text"] = _EXPLICIT_CLOCKS[case_id, proposal["locator"]]
    if "work_state" in fields and proposal["modality"] == "planned":
        fields["work_state"] = "planned"
    return fields


class ReviewedProvider(import_model.OpenRouter):
    def __init__(self, case):
        super().__init__("offline-review", FULL_MODEL, PROVIDER, 4096, forced_tool=True)
        self.case = case
        self.paths = {}
        self.sent = {}
        self.negative = {}
        self.controls = []
        by_locator = {}
        for evidence in case["evidence"]:
            by_locator.setdefault(evidence["locator"], []).append(evidence)
        for proposal in case["expected_proposals"]:
            matches = by_locator[proposal["locator"]]
            evidence = matches.pop(0) if len(matches) > 1 else matches[0]
            self.controls.append((proposal, evidence))

    def estimate(self, messages, *, tool=None):
        return Decimal(0)

    def complete(self, messages, *, tool=None):
        current = json.loads(messages[1]["content"])["current"]
        candidates = []
        path = self.paths[current["record_id"]]
        for number, (proposal, evidence) in enumerate(self.controls):
            if path != evidence["path"]:
                continue
            if evidence["locator"].startswith("/messages/") and evidence["locator"] != current["locator"]:
                continue
            selector = _selection(current, evidence)
            if selector is None or number in self.sent:
                continue
            self.sent[number] = (current["record_id"], len(candidates))
            if proposal["expected_outcome"] != "absent":
                candidate = _wire_candidate(proposal, selector, self.case["id"], tool)
                if "literal_value" in proposal:
                    candidate["value"] = proposal["literal_value"]
                if self.case["id"] == "S2-03" and proposal["locator"] == "/messages/32":
                    preceding = json.loads(messages[1]["content"])["preceding"]
                    source, = [i for i, record in enumerate(preceding, 1)
                               if record["locator"] == "/messages/28"]
                    candidate["context"] = [{"source": source, "line": 1}]
                candidates.append(candidate)
            if bad := _FALSE_POSITIVES.get((self.case["id"], evidence["locator"])):
                subject, name, value = bad
                self.negative[evidence["locator"]] = (current["record_id"], len(candidates))
                candidates.append(_wire_candidate({
                    "kind": "property", "name": name, "modality": "asserted", "value": value,
                    "asset_id": None, "time_basis": "source",
                }, selector, self.case["id"], tool) | {"subject": subject})
        return json.dumps({"candidates": candidates}, ensure_ascii=False), Decimal(0)


def _parsed_time(value):
    return datetime.fromisoformat(value) if value else None


@pytest.mark.parametrize("case", _LABELS["cases"], ids=lambda case: case["id"])
def test_reviewed_case_through_native_api(case, client, tmp_path, monkeypatch, fresh_client):
    def no_provider_network(*args, **kwargs):
        pytest.fail("reviewed offline controls must never reach a provider")

    clock = _LABELS["fixture_clock"]
    monkeypatch.setenv("ULTRAHACK_IMPORT_TOKEN", "qa-import")
    monkeypatch.setattr(import_model, "_request", no_provider_network)
    monkeypatch.setattr(import_evidence, "utc_now", lambda: _parsed_time(clock["submitted_at"]))
    subprocess.run([sys.executable, "-m", "backend.grid_dataset"], check=True, capture_output=True)
    digests = {evidence["path"]: evidence["artifact_sha256"] for evidence in case["evidence"]}
    for path in digests:
        destination = tmp_path / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        copyfile(DEFAULT_ROOT / path, destination)
    provider = ReviewedProvider(case)
    manifest = CorpusManifest("a" * 40, "b" * 40, digests)

    def run(target, model):
        def api(method, path, **kwargs):
            response = target.request(method, path, headers=AUTH, **kwargs).raise_for_status().json()
            if path == "/api/source-evidence":
                provider.paths.update(dict.fromkeys(response["record_ids"], kwargs["json"]["path"]))
            return response

        return run_import(api, model, tmp_path, DATASET_ID, (case["scenario"],), "grid-v1", manifest=manifest)

    capture = tmp_path / "offline-attempts.jsonl"
    with capture.open("x", encoding="utf-8") as stream:
        result = run(client, RecordingModel(provider, stream))
    observed = _assert_case(client, case, provider, result)
    if case["id"] in _REPLAY_CASES:
        with fresh_client() as clean:
            subprocess.run([sys.executable, "-m", "backend.grid_dataset"], check=True, capture_output=True)
            replayed = run(clean, ReplayModel(capture))
            assert replayed["projection_id"] != result["projection_id"]
            assert replayed["record_counts"] == result["record_counts"]
            assert _assert_case(clean, case, provider, replayed) == observed

            def persisted_ids():
                return [
                    _query("SELECT id FROM claims ORDER BY id"),
                    _query("SELECT id FROM fact_versions ORDER BY id"),
                ]

            before = persisted_ids()
            repeated = run(clean, ReplayModel(capture))
            assert repeated["status"] == "complete", repeated["error"]
            assert repeated["projection_id"] == replayed["projection_id"]
            assert repeated["record_counts"]["reused"] == (
                replayed["record_counts"].get("accepted", 0) + replayed["record_counts"].get("zero_claims", 0)
            )
            assert persisted_ids() == before


def _assert_case(client, case, provider, result):
    failures = [record for item in result["files"] for record in item["records"]
                if record["status"] in {"failed", "rejected_candidates", "unattempted"}]
    assert result["status"] == "complete", (result["error"], failures)
    assert all(item["status"] == "parsed" for item in result["files"])
    receipt_rows = _query("""
        SELECT e.record_id, c.ordinal, c.interpretation, c.rejection, c.claim_id, r.metadata
        FROM import_extractions e JOIN import_candidates c ON c.extraction_id = e.id
        JOIN import_records r ON r.id = e.record_id
        WHERE e.run_id = :run
    """, run=result["run_id"])
    candidates = {(row["record_id"], row["ordinal"]): row for row in receipt_rows}
    assert provider.negative.keys() == {locator for case_id, locator in _FALSE_POSITIVES if case_id == case["id"]}
    for key in provider.negative.values():
        assert key in candidates and not candidates[key]["claim_id"], key

    unavailable = {
        (item["path"], record["locator"], payload["evidence"])
        for item in result["files"] for record in item["records"] for payload in record.get("unavailable", [])
    }
    expected_versions = []
    for i, (proposal, evidence) in enumerate(provider.controls):
        outcome = proposal["expected_outcome"]
        if outcome == "absent":
            if proposal["name"] in {"image_only_observation", "translation_only_observation"}:
                assert any(path == evidence["path"] and locator == evidence["locator"]
                           and evidence["span"] in marker for path, locator, marker in unavailable)
            else:
                assert i in provider.sent, proposal
            continue
        assert i in provider.sent, proposal
        row = candidates[provider.sent[i]]
        assert row["rejection"] is None, (proposal, row["rejection"])
        actual = row["interpretation"]
        assert bool(row["claim_id"]) == (outcome == "projected"), (proposal, actual)
        if outcome == "projected":
            expected_versions.append((case["scenario"], f"{proposal['asset_id']}.{proposal['name']}", row["claim_id"]))
        assert actual["kind"] == proposal["kind"]
        assert actual["modality"] == proposal["modality"]
        assert actual["name"] == proposal["name"]
        assert actual["resolved_subject_id"] == proposal["asset_id"]
        assert actual["attribution"]["reported"] == proposal["attribution"]
        if source_role := evidence.get("source_role"):
            assert row["metadata"]["row_hidden"]
            assert f"\t{source_role}\t" in actual["citation"]["quote"]
            assert actual["value_citation"]["locator"] == evidence["locator"]
            assert actual["value_citation"]["quote"] == evidence["span"]
        if evidence.get("source_type") == "EECOMM snapshot":
            assert actual["origin"]["type"] == "unknown"
            assert actual["grouping"]["status"] == "unresolved"
        if proposal["kind"] != "property" and proposal["value"] is not None:
            assert actual["value"] == proposal["value"]
            assert actual["value_citation"]["quote"] == proposal["value"]
        if proposal["kind"] == "property":
            expected = proposal["value"]
            if proposal["name"] == "interrupted_load_mw":
                profile, = _query("SELECT document_json FROM ontology_configurations WHERE version = 'grid-v1'")
                unit = json.loads(profile["document_json"])["properties"][proposal["name"]]["unit"]
                assert unit.casefold() == proposal["unit"].casefold()
                expected = int(expected)
            assert actual["value"] == expected
        citation = actual["citation"]
        assert evidence["span"] in citation["quote"]
        assert (citation["path"], citation["sha256"]) == (evidence["path"], evidence["artifact_sha256"])
        if not evidence.get("source_role"):
            assert citation["locator"] == proposal["locator"]
        if "reported_clock" in proposal:
            assert actual["time_text"] == proposal["reported_clock"]
            assert actual["source_available_at"] == evidence["source_available_at"]
        assert _parsed_time(actual["event_at"]) == _parsed_time(proposal["event_at"])
        assert actual["time_basis"] == _TIME_BASIS[proposal["time_basis"]]
    claims = _query("""
        SELECT scenario_id, id FROM claims WHERE projection_id = :projection
    """, projection=result["projection_id"])
    assert sorted((row["scenario_id"], row["id"]) for row in claims) == sorted(
        (scenario, claim_id) for scenario, _, claim_id in expected_versions
    )
    versions = _query("""
        SELECT scenario_id, fact_key, claim_id FROM fact_versions WHERE projection_id = :projection
    """, projection=result["projection_id"])
    assert sorted((row["scenario_id"], row["fact_key"], row["claim_id"]) for row in versions) == sorted(expected_versions)
    historical = []
    for check in case["fact_checks"]:
        for scenario in SCENARIOS:
            fetched = client.get(f"/api/facts/{check['fact_key']}", params={
                "scenario_id": scenario, "projection_id": result["projection_id"],
                "valid_at": check["valid_at"], "known_at": check["known_at"],
            }).raise_for_status().json()
            if scenario != case["scenario"]:
                assert fetched["fact"] is None
                assert fetched["evidence"] == fetched["conflicts"] == []
                continue
            assert fetched["conflicts"] == []
            for item in fetched["evidence"]:
                assert item["scenario_id"] == scenario
                assert _parsed_time(item["observed_at"]) <= _parsed_time(check["valid_at"])
                assert _parsed_time(item["source_available_at"]) <= _parsed_time(check["valid_at"])
                assert _parsed_time(item["known_at"]) <= _parsed_time(check["known_at"])
            assert (fetched["fact"] or {}).get("value") == check["expected_value"], (check, fetched["fact"])
            fact = fetched["fact"] or {}
            evidence = [(item["source_id"], item["observed_at"], item["provenance"]["citation"])
                        for item in fetched["evidence"]]
            source_citations = {(source["path"], proposal["locator"])
                                for proposal, source in provider.controls
                                if proposal["expected_outcome"] == "projected"
                                and f"{proposal['asset_id']}.{proposal['name']}" == check["fact_key"]}
            assert {(citation["path"], citation["locator"]) for _, _, citation in evidence} <= source_citations
            current = [item["provenance"]["citation"]["locator"] for item in fetched["evidence"]
                       if item["id"] == fact.get("claim_id")]
            expected_locator = check["expected_citation_locator"]
            assert current == ([expected_locator] if expected_locator else [])
            historical.append((fact.get("value"), fact.get("observed_at"), fact.get("source_available_at"), evidence))
    return historical
