"""One-to-one S2 adjudication and separated evaluation metrics."""

from copy import deepcopy

import pytest

from backend.score_s2 import _verify_scope, review_template, score


@pytest.fixture
def packet():
    def record(identity, scope, units):
        return {"record_id": identity, "scope": scope, "proposals": [{"units": [{"id": unit} for unit in units]}]}

    return {
        "format": "ultrahack-s2-scorecard-v1", "run_id": "run", "projection_id": "projection",
        "capture_sha256": "abc",
        "cases": [
            {
                "id": "iteration-case", "split": "iteration",
                "records": [
                    record("primary", "scored", ("parent", "observation", "repeated")),
                    record("previous", "context_only", ("excluded",)),
                    record("omission", "missing_payload", ("translation",)),
                ],
                "expected_proposals": [
                    {"id": "activity", "record_id": "primary", "expected_outcome": "evidence_only"},
                    {"id": "voltage", "record_id": "primary", "expected_outcome": "projected"},
                    {"id": "not_translated", "record_id": "omission", "expected_outcome": "absent"},
                ],
                "fact_checks": [{"id": "history"}],
            },
            {
                "id": "held-out-case", "split": "held_out",
                "records": [{"record_id": "silent", "scope": "scored", "proposals": []}],
                "expected_proposals": [
                    {"id": "held-out-positive", "record_id": "silent", "expected_outcome": "evidence_only"},
                ],
                "fact_checks": [],
            },
        ],
    }


def _adjudicate(packet):
    review = review_template(packet)
    decisions = {
        "parent": ("out_of_scope", None),
        "observation": ("matched", "voltage"),
        "repeated": ("duplicate", None),
        "translation": ("unsupported", None),
    }
    for key, (verdict, expected) in decisions.items():
        review["units"][key].update(verdict=verdict, expectation_id=expected, reason="Source reviewed")
    review["absences"]["not_translated"].update(verdict="fail", unit_ids=["translation"], reason="Unsupported translated detail")
    review["facts"]["history"].update(verdict="pass", reason="Verified winning citation and both cutoffs")
    return review


def test_s2_counts_semantic_units_and_keeps_raw_objects_facts_and_splits_separate(packet):
    review = _adjudicate(packet)
    assert "excluded" not in review["units"]
    result = score(packet, review)["splits"]

    iteration = result["iteration"]
    assert iteration["raw_proposal_objects_in_reviewed_records"] == 2
    assert iteration["precision"] == {"numerator": 1, "denominator": 3}
    assert iteration["recall"] == {"numerator": 1, "denominator": 2}
    assert (iteration["absence_fail"], iteration["fact_pass"], iteration["missed"]) == (1, 1, 1)
    assert result["held_out"]["precision"] == {"numerator": 0, "denominator": 0}
    assert result["held_out"]["recall"] == {"numerator": 0, "denominator": 1}


def test_s2_review_rejects_double_matches_or_cross_record_matches(packet):
    review = _adjudicate(packet)
    duplicate = deepcopy(review)
    duplicate["units"]["repeated"].update(verdict="matched", expectation_id="voltage")
    with pytest.raises(ValueError, match="unique"):
        score(packet, duplicate)
    review["units"]["translation"].update(verdict="matched", expectation_id="activity")
    with pytest.raises(ValueError, match="exact case and record"):
        score(packet, review)


def test_s2_review_requires_capture_identity_and_completed_checks(packet):
    review = _adjudicate(packet)
    review["capture_sha256"] = "other"
    with pytest.raises(ValueError, match="different capture"):
        score(packet, review)
    review["capture_sha256"] = packet["capture_sha256"]
    review["facts"]["history"]["verdict"] = None
    with pytest.raises(ValueError, match="fact decision is unresolved"):
        score(packet, review)
    review = _adjudicate(packet)
    review["units"].pop("parent")
    with pytest.raises(ValueError, match="Incomplete units"):
        score(packet, review)


def test_s2_canonical_scope_rejects_truncated_packet():
    with pytest.raises(ValueError, match="all eight cases"):
        _verify_scope({"cases": []}, {"cases": []})


def test_s2_absence_fail_needs_in_scope_proposal_ids(packet):
    review = _adjudicate(packet)
    review["absences"]["not_translated"]["unit_ids"] = ["observation"]
    with pytest.raises(ValueError, match="cite all in-scope"):
        score(packet, review)
    review["absences"]["not_translated"].update(verdict="pass", unit_ids=["translation"])
    with pytest.raises(ValueError, match="contradicts"):
        score(packet, review)
