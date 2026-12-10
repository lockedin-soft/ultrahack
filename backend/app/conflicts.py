"""Policy and evidence rules for bitemporal disagreements."""

from collections import defaultdict
from datetime import datetime
from fractions import Fraction
from itertools import chain, combinations, groupby
import json
import re
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, text

from ..import_dataset import LOCAL_ZONE


_OUT_OF_SERVICE = '"out_of_service"'
_IN_SERVICE = '"in_service"'
_TRIP_CLOCK = re.compile(
    r"\b(?:tripped|déclenché(?:e?s)?|uitgevallen)\s+(?:at\s+|à\s+|om\s+)?"
    r"(?P<clock>(?P<hour>[01]?\d|2[0-3])[:hu](?P<minute>[0-5]\d)(?::(?P<second>[0-5]\d))?)"
    r"(?![\d:])",
    re.IGNORECASE,
)


_FACT_VERSIONS_SCOPE = """
    FROM fact_versions AS f JOIN claims AS c ON c.id = f.claim_id
    WHERE f.projection_id = :projection_id AND f.scenario_id = :scenario_id
      AND f.valid_from <= :valid_at AND f.recorded_at <= :known_at AND NOT f.withdrawn
"""
_FACT_EVIDENCE = text("""
    SELECT c.*, f.id AS fact_version_id, f.label AS fact_label, f.valid_from
""" + _FACT_VERSIONS_SCOPE + """
    AND f.fact_key = :fact_key
    ORDER BY c.observed_at, c.recorded_at, c.id
""")
_REPORTED_EVIDENCE = text("""
    SELECT c.id, c.corrects_claim_id, c.retracted_at, c.value_json, c.resolved_subject_id,
           c.property_name, c.observed_at, c.recorded_at, c.source_id, c.source_available_at, c.provenance_json,
           f.fact_key AS projected_key, f.id AS fact_version_id, f.label AS fact_label, f.valid_from
""" + _FACT_VERSIONS_SCOPE + """
    AND f.label = 'reported'
    ORDER BY f.fact_key
""")

_CONFLICT_ROWS = text("""
    SELECT c.*, r.operator_id, r.reason, r.valid_at, r.recorded_at
    FROM conflicts AS c LEFT JOIN conflict_resolutions AS r
      ON r.id = c.id AND r.valid_at <= :valid_at AND r.recorded_at <= :known_at
    WHERE c.projection_id = :projection_id AND c.scenario_id = :scenario_id AND c.fact_key = :fact_key
      AND c.opened_at <= :valid_at AND c.opened_recorded_at <= :known_at
    ORDER BY c.opened_at, c.opened_recorded_at, c.id
""")


def policy_value(config: dict, prop: str, key: str) -> Any:
    policies = config["policies"]
    overrides = policies.get("property_overrides", {}).get(prop, {})
    if key in overrides:
        return overrides[key]
    if key in {"conflict_window_minutes", "authority"}:
        return policies[key]
    if key in config["properties"][prop]:
        return config["properties"][prop][key]
    return policies["tolerances" if key == "tolerance" else key][prop]


def source_authority(config: dict, report: dict) -> tuple[str | None, int | float]:
    policy = policy_value(config, report["property"], "authority")
    role = policy["source_roles"].get(report["source_id"])
    return role, policy["role_ranks"].get(role, policy["unmapped_rank"])


class Evidence:
    def __init__(self, rows: list):
        self.rows = rows
        self.by_id = {row["id"]: row for row in rows}
        self.corrections = defaultdict(list)
        for row in rows:
            if row["corrects_claim_id"] is not None:
                self.corrections[row["corrects_claim_id"]].append(row)

    def active(self, row: Any, valid_at: datetime, known_at: datetime) -> bool:
        if row["retracted_at"] is not None and row["retracted_at"] <= known_at:
            return False
        if row["id"] not in self.corrections:
            return True
        pending = list(self.corrections[row["id"]])
        while pending:
            correction = pending.pop()
            if correction["valid_from"] > valid_at or correction["recorded_at"] > known_at:
                continue
            if correction["retracted_at"] is None or correction["retracted_at"] > known_at:
                return False
            pending.extend(self.corrections.get(correction["id"], ()))
        return True

    def conflict_opened(self, pair: Any) -> bool:
        # A backdated correction can arrive after this pair was persisted.
        # Evaluate both sides at the opening clocks, not at arrival or read time.
        first, second = (self.by_id[pair[key]] for key in ("first_id", "second_id"))
        opened_at, known_at = pair["opened_at"], pair["opened_recorded_at"]
        if not (self.active(first, opened_at, known_at) and self.active(second, opened_at, known_at)):
            return False
        if not is_trip_time_pair(first, second):
            return True
        earlier, later = sorted((first["observed_at"], second["observed_at"]))
        return not any(row["value_json"] == _IN_SERVICE and earlier < row["observed_at"] <= later
                       and row["valid_from"] <= opened_at and row["recorded_at"] <= known_at
                       and self.active(row, opened_at, known_at) for row in self.rows)


def fact_evidence(conn: Connection, params: dict) -> Evidence:
    return Evidence(conn.execute(_FACT_EVIDENCE, params).mappings().all())


def reported_evidence_by_key(conn: Connection, params: dict):
    rows = conn.execute(_REPORTED_EVIDENCE, params).mappings()
    for key, reports in groupby(rows, key=lambda row: row["projected_key"]):
        yield key, Evidence(list(reports))


def conflict_rows(conn: Connection, params: dict):
    return conn.execute(_CONFLICT_ROWS, params).mappings()


def has_open_conflict(conn: Connection, params: dict) -> bool:
    undecided = (row for row in conflict_rows(conn, params) if row["operator_id"] is None)
    if (first := next(undecided, None)) is None:
        return False
    evidence = fact_evidence(conn, params)
    # Rules about the current value can still act when only the trip time is disputed.
    return any(not is_trip_time_pair(evidence.by_id[row["first_id"]], evidence.by_id[row["second_id"]])
               and evidence.conflict_opened(row) for row in chain((first,), undecided))


def is_trip_time_pair(first: Any, second: Any) -> bool:
    # Ordinary stored conflicts always have unequal values. These pairs agree on state.
    return first["property_name"] == "operating_status" and first["value_json"] == second["value_json"] == _OUT_OF_SERVICE


def _explicit_trip_time(report: Any) -> bool:
    if report["property_name"] != "operating_status" or report["value_json"] != _OUT_OF_SERVICE:
        return False
    provenance = json.loads(report["provenance_json"])
    if not isinstance(provenance, dict):
        return False
    origin = provenance.get("origin")
    if isinstance(origin, dict) and origin.get("type") in ("copy_of", "snapshot_entry"):
        return False
    citation = provenance.get("citation")
    quote = citation.get("quote") if isinstance(citation, dict) else None
    if not isinstance(quote, str):
        return False
    workbook = provenance.get("extraction_rule") == "confirmed-workbook-operating-state-v1"
    local = report["observed_at"].astimezone(LOCAL_ZONE)
    # Match the stated trip to the projected event clock. A post or workbook row
    # timestamp on its own does not assert when the equipment tripped.
    return any((workbook or provenance.get("time_text") == match["clock"])
               and (local.hour, local.minute, local.second) == tuple(
                   int(match[part] or 0) for part in ("hour", "minute", "second"))
               for match in _TRIP_CLOCK.finditer(quote))


def _candidate(first: Any, second: Any, projection_id: str) -> dict:
    first_id, second_id = sorted((first["id"], second["id"]))
    identifier = str(uuid5(NAMESPACE_URL, f"ultrahack:conflict:{projection_id}:{(first_id, second_id)!r}"))
    return {
        "id": identifier, "first_id": first_id, "second_id": second_id,
        "opened_at": max(first["valid_from"], second["valid_from"]),
        "opened_recorded_at": max(first["recorded_at"], second["recorded_at"]),
    }


def trip_time_candidates(evidence: Evidence, projection_id: str, new_claim_id: str | None = None):
    rows = [row for row in evidence.rows if _explicit_trip_time(row)]
    for first, second in combinations(rows, 2):
        if new_claim_id is not None and new_claim_id not in (first["id"], second["id"]):
            continue
        if first["source_id"] == second["source_id"] or first["observed_at"] == second["observed_at"]:
            continue
        yield _candidate(first, second, projection_id)


def conflict_candidates(evidence: Evidence, config: dict, projection_id: str, new_claim_id: str | None):
    rows = evidence.rows
    if len(rows) < 2:
        return
    if new_claim_id is None:
        pairs = combinations(rows, 2)
    else:
        new = evidence.by_id[new_claim_id]
        pairs = ((row, new) for row in rows if row is not new)
    policies = {}
    for first, second in pairs:
        if first["source_id"] == second["source_id"] or (
            first["resolved_subject_id"], first["property_name"]
        ) != (second["resolved_subject_id"], second["property_name"]):
            continue
        prop = first["property_name"]
        if prop not in policies:
            window = Fraction(str(policy_value(config, prop, "conflict_window_minutes")))
            freshness = Fraction(str(policy_value(config, prop, "freshness_minutes")))
            tolerance = (
                Fraction(str(policy_value(config, prop, "tolerance")))
                if config["properties"][prop]["datatype"] == "number" else None
            )
            policies[prop] = min(window, freshness) * 60_000_000, tolerance
        max_gap_us, tolerance = policies[prop]
        gap = abs(second["observed_at"] - first["observed_at"])
        if gap.days * 86_400_000_000 + gap.seconds * 1_000_000 + gap.microseconds > max_gap_us:
            continue
        if tolerance is None:
            agree = first["value_json"] == second["value_json"]
        else:
            agree = abs(Fraction(first["value_json"]) - Fraction(second["value_json"])) <= tolerance
        if agree:
            continue
        yield _candidate(first, second, projection_id)
