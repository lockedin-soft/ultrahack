"""Policy and evidence rules for bitemporal disagreements."""

from collections import defaultdict
from datetime import datetime
from fractions import Fraction
from itertools import combinations
from typing import Any
from uuid import NAMESPACE_URL, uuid5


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
            if correction["observed_at"] > valid_at or correction["recorded_at"] > known_at:
                continue
            if correction["retracted_at"] is None or correction["retracted_at"] > known_at:
                return False
            pending.extend(self.corrections.get(correction["id"], ()))
        return True

    def conflict_opened(self, pair: Any) -> bool:
        # A backdated correction can arrive after this pair was persisted.
        # Evaluate both sides at the opening clocks, not at arrival or read time.
        return all(
            self.active(self.by_id[pair[key]], pair["opened_at"], pair["opened_recorded_at"])
            for key in ("first_id", "second_id")
        )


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
        field_time = max(first["observed_at"], second["observed_at"])
        gap = abs(second["observed_at"] - first["observed_at"])
        if gap.days * 86_400_000_000 + gap.seconds * 1_000_000 + gap.microseconds > max_gap_us:
            continue
        if tolerance is None:
            agree = first["value_json"] == second["value_json"]
        else:
            agree = abs(Fraction(first["value_json"]) - Fraction(second["value_json"])) <= tolerance
        if agree:
            continue
        record_time = max(first["recorded_at"], second["recorded_at"])
        first_id, second_id = sorted((first["id"], second["id"]))
        identifier = str(uuid5(NAMESPACE_URL, f"ultrahack:conflict:{projection_id}:{(first_id, second_id)!r}"))
        yield {
            "id": identifier, "first_id": first_id, "second_id": second_id,
            "opened_at": field_time, "opened_recorded_at": record_time,
        }
