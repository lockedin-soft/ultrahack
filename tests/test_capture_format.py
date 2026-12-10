"""Saved attempt formats retain raw extraction output without replaying spend."""

import json
from decimal import Decimal
from types import SimpleNamespace

import pytest

from backend.import_replay import ExtractionAttempt, RecordingModel, ReplayModel


_MODEL = "forced-evidence-v7:openrouter:openai/example@azure:max-tokens=4096"
_MESSAGES = [{"role": "system", "content": "Cite the source."},
             {"role": "user", "content": '{"preceding":["Earlier","Viaduc éclairé"],"current":"Report"}'}]
_TOOL = {"type": "function", "function": {"name": "propose_evidence", "parameters": {
    "type": "object", "properties": {"candidates": {"type": "array"}},
}}}
_RAW_OUTPUT = ' { "candidates": [] }\n'
_ATTEMPT = ExtractionAttempt(output=_RAW_OUTPUT, bound=Decimal("0.1200"), charge=Decimal("0.0020"))


def _write_capture(path, attempt=_ATTEMPT):
    with path.open("x", encoding="utf-8") as stream:
        recorder = RecordingModel(SimpleNamespace(version=_MODEL, forced_tool=True), stream)
        recorder.record_attempt(_MESSAGES, attempt, tool=_TOOL)
    return tuple(map(json.loads, path.read_text(encoding="utf-8").splitlines()))


def _replace_capture(path, header, record):
    path.write_text(json.dumps(header) + "\n" + json.dumps(record) + "\n", encoding="utf-8")


def test_capture_stores_exact_request_and_observed_charge(tmp_path):
    capture = tmp_path / "responses.jsonl"
    header, row = _write_capture(capture)
    assert header == {"format": "ultrahack-extraction-responses-v4", "model_version": _MODEL, "forced_tool": True}
    assert row["messages"] == _MESSAGES
    assert row["tool"] == _TOOL
    assert row["output"] == _RAW_OUTPUT
    assert (row["max_charge_usd"], row["charged_usd"]) == ("0.1200", "0.0020")

    replay = ReplayModel(capture)
    assert replay.version == _MODEL and replay.forced_tool
    assert replay.attempt(_MESSAGES, tool=_TOOL) == ExtractionAttempt(output=_RAW_OUTPUT, charge=Decimal(0))
    assert replay.attempt(_MESSAGES[::-1], tool=_TOOL).error
    assert replay.attempt(_MESSAGES, tool=None).error


def test_capture_retains_an_unconfirmed_terminal_charge(tmp_path):
    capture = tmp_path / "responses.jsonl"
    failure = ExtractionAttempt(error="unknown charge", stop="unconfirmed_tool_charge", bound=Decimal("0.1200"))
    _, row = _write_capture(capture, attempt=failure)
    assert (row["max_charge_usd"], row["charged_usd"]) == ("0.1200", None)
    replayed = ReplayModel(capture).attempt(_MESSAGES, tool=_TOOL)
    assert replayed == ExtractionAttempt(error=failure.error, stop=failure.stop, charge=Decimal(0))


@pytest.mark.parametrize(("field", "value", "error"), [
    ("messages", _MESSAGES[::-1], "request"),
    ("messages", [{"role": 7, "content": "bad role"}], "request"),
    ("tool", None, "request"),
    ("tool", {"type": "function", "function": {"name": "proposal", "parameters": {}}}, "request"),
    ("max_charge_usd", "NaN", "accounting"),
    ("charged_usd", "-0.1", "accounting"),
    ("charged_usd", 5, "accounting"),
])
def test_capture_rejects_modified_request_or_invalid_accounting(tmp_path, field, value, error):
    capture = tmp_path / "responses.jsonl"
    header, row = _write_capture(capture)
    _replace_capture(capture, header, {**row, field: value})
    with pytest.raises(ValueError, match=f"{error} at line 2"):
        ReplayModel(capture)


def test_capture_rejects_modified_model_identity(tmp_path):
    capture = tmp_path / "responses.jsonl"
    header, row = _write_capture(capture)
    _replace_capture(capture, {**header, "model_version": _MODEL.replace("@azure", "@other")}, row)
    with pytest.raises(ValueError, match="request at line 2"):
        ReplayModel(capture)


def test_legacy_v3_capture_replays_exact_request(tmp_path):
    capture = tmp_path / "responses.jsonl"
    _replace_capture(
        capture,
        {"format": "ultrahack-extraction-responses-v3", "model_version": _MODEL, "forced_tool": True},
        {"request_sha256": "cfc078c743c092e9807ae9c2967e402fab7c319b8a1652b16a5051ba84bdc00a",
         "output": _RAW_OUTPUT, "error": None, "stop": None},
    )
    replay = ReplayModel(capture)
    assert replay.attempt(_MESSAGES, tool=_TOOL).output == _RAW_OUTPUT
    assert replay.attempt(_MESSAGES[:-1], tool=_TOOL).error


@pytest.mark.parametrize("changes", [
    pytest.param({"charged_usd": None}, id="uncharged-success"),
    pytest.param({"charged_usd": "0.13"}, id="over-bound-success"),
    pytest.param({"output": None, "error": "failed", "stop": "budget_stop", "max_charge_usd": "0"},
                 id="charged-budget-stop"),
    pytest.param({"output": None, "error": "failed", "stop": "unbounded_route", "charged_usd": None},
                 id="reservation-without-a-bound"),
    pytest.param({"error": "failed", "stop": "charge_outside_bound"}, id="no-reported-overrun"),
    pytest.param({"output": None, "error": "failed", "stop": "unconfirmed_tool_charge"},
                 id="confirmed-unknown-charge"),
    pytest.param({"output": None, "error": "failed", "charged_usd": None}, id="missing-native-charge-stop"),
    pytest.param({"output": None, "error": "failed", "stop": "unknown"}, id="unknown-stop"),
])
def test_capture_rejects_contradictory_terminal_accounting(tmp_path, changes):
    capture = tmp_path / "responses.jsonl"
    header, row = _write_capture(capture)
    _replace_capture(capture, header, {**row, **changes})
    with pytest.raises(ValueError, match="Contradictory saved attempt accounting at line 2"):
        ReplayModel(capture)


@pytest.mark.parametrize(("wire_fragment", "error"), [
    ('"type": "object", "type": "object"', "duplicate key"),
    ('"type": "object", "bad": NaN', "nonfinite number"),
    ('"type": "object", "bad": 1e500', "nonfinite number"),
])
def test_capture_rejects_ambiguous_request_json(tmp_path, wire_fragment, error):
    capture = tmp_path / "responses.jsonl"
    _write_capture(capture)
    original = capture.read_text(encoding="utf-8")
    capture.write_text(original.replace('"type": "object"', wire_fragment, 1), encoding="utf-8")
    with pytest.raises(ValueError, match=error):
        ReplayModel(capture)


@pytest.mark.parametrize("attempt", [
    pytest.param(ExtractionAttempt(error="too large"), id="native-oversized-prompt"),
    pytest.param(ExtractionAttempt(error="invalid envelope", bound=Decimal("0.12"), charge=Decimal("0.01")),
                 id="in-cap-malformed-envelope"),
    pytest.param(ExtractionAttempt(output="invalid raw arguments", bound=Decimal("0.12"), charge=Decimal("0.01")),
                 id="in-cap-malformed-arguments"),
    pytest.param(ExtractionAttempt(output=_RAW_OUTPUT, error="overrun", stop="charge_outside_bound",
                                   bound=Decimal("0.12"), charge=Decimal("0.13")), id="overrun"),
    pytest.param(ExtractionAttempt(error="exceeds budget", stop="budget_stop"), id="budget-stop"),
    pytest.param(ExtractionAttempt(error="route", stop="unbounded_route"), id="unbounded-route"),
    pytest.param(ExtractionAttempt(output=_RAW_OUTPUT, charge=Decimal(0)), id="zero-cost-fixture"),
])
def test_capture_replays_valid_terminal_dispositions_with_zero_spend(tmp_path, attempt):
    capture = tmp_path / "responses.jsonl"
    _write_capture(capture, attempt=attempt)
    assert ReplayModel(capture).attempt(_MESSAGES, tool=_TOOL) == ExtractionAttempt(
        output=attempt.output, error=attempt.error, stop=attempt.stop, charge=Decimal(0),
    )


def test_capture_replays_legacy_non_tool_provider_failure_with_unknown_charge(tmp_path):
    capture = tmp_path / "responses.jsonl"
    failure = ExtractionAttempt(error="failed", bound=Decimal("0.12"))
    with capture.open("x", encoding="utf-8") as stream:
        recorder = RecordingModel(SimpleNamespace(version="non-tool-fixture"), stream)
        recorder.record_attempt(_MESSAGES, failure)
    assert ReplayModel(capture).attempt(_MESSAGES) == ExtractionAttempt(error="failed", charge=Decimal(0))
