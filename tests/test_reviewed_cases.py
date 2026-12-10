"""Preflight source-reviewed labels against the original dataset readers."""

import json
from collections import Counter
from datetime import datetime
from hashlib import sha256
from pathlib import Path

from backend.import_dataset import DEFAULT_ROOT, SCENARIOS, parse_dataset_source


def test_original_sources_match_reviewed_case_labels():
    labels = json.loads(Path(__file__).with_name("reviewed-extraction-cases.json").read_text(encoding="utf-8"))
    cases = labels["cases"]
    assert len({case["id"] for case in cases}) == len(cases) == 24
    assert Counter((case["scenario"], case["split"]) for case in cases) == {
        (scenario, split): count
        for scenario in SCENARIOS
        for split, count in (("iteration", 6), ("held_out", 2))
    }
    parsed = {}
    source_splits = {}
    for case in cases:
        for evidence in case["evidence"]:
            relative = Path(evidence["path"])
            locator = evidence["locator"]
            assert relative.parts[0] == SCENARIOS[case["scenario"]]
            source = (relative, locator)
            assert source_splits.setdefault(source, case["split"]) == case["split"], source
            if relative not in parsed:
                path = DEFAULT_ROOT / relative
                raw = path.read_bytes()
                parsed[relative] = (sha256(raw).hexdigest(), parse_dataset_source(DEFAULT_ROOT, path, relative.parts[1], raw))
            digest, records = parsed[relative]
            assert digest == evidence["artifact_sha256"], source
            spans = []
            for record in records:
                if record.locator == locator and evidence["span"] in record.body:
                    spans.append(record)
                for segment in record.metadata.get("segments", []):
                    if segment["locator"] == locator and evidence["span"] in record.body[segment["start"]:segment["end"]]:
                        spans.append(record)
            assert len(spans) == 1, (case["id"], relative, locator, len(spans))
            if reported := evidence.get("reported_source_at"):
                assert spans[0].source_time == datetime.fromisoformat(reported), source
                assert spans[0].metadata["time_uncertainty"] == "source_event_clock_conflict", source
            if expected_time := evidence["source_available_at"]:
                assert spans[0].source_time == datetime.fromisoformat(expected_time), source
