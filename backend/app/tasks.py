"""Validate declarative rules and materialize tasks from scoped fact history."""

from __future__ import annotations

import json
import math
from collections.abc import Iterator, Mapping
from datetime import datetime, timedelta
from itertools import groupby
from operator import itemgetter
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import Connection, Engine, text

from .conflicts import Evidence, has_open_conflict


def _settings(value: Any, path: str, required: set[str], optional: set[str] | frozenset[str] = frozenset()) -> dict:
    if not isinstance(value, dict) or not all(isinstance(key, str) for key in value):
        raise HTTPException(422, f"{path} must be a mapping with string keys")
    if missing := required - value.keys():
        raise HTTPException(422, f"{path} is missing required settings: {sorted(missing)}")
    if unsupported := value.keys() - required - optional:
        raise HTTPException(422, f"{path} has unsupported settings: {sorted(unsupported)}")
    return value


def _seconds(value: Any, path: str) -> None:
    if type(value) is not int or not 0 <= value <= timedelta.max.days * 86400 + 86399:
        raise HTTPException(422, f"{path} must be a representable non-negative integer number of seconds")


def _nonempty(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _equal(actual: Any, expected: Any) -> bool:
    if type(expected) in (int, float):
        return type(actual) in (int, float) and actual == expected
    return type(actual) is type(expected) and actual == expected


def _valid_literal(definition: dict, value: Any) -> bool:
    # Conditions compare scalars, never YAML objects, timestamps, or expressions.
    if type(value) not in (str, bool, int, float, type(None)) or (
        type(value) is float and not math.isfinite(value)
    ):
        return False
    match definition["datatype"]:
        case "text" | "string" | "datetime":
            return isinstance(value, str)
        case "number":
            return type(value) in (int, float)
        case "boolean":
            return type(value) is bool
        case "enum":
            return any(_equal(member, value) for member in definition["values"])
        case "json":
            return True
    return False


def validate_task_rules(config: dict) -> None:
    rules = config.get("task_rules", {})
    if not isinstance(rules, dict):
        raise HTTPException(422, "task_rules must be a mapping keyed by rule ID")
    for rule_id, definition in rules.items():
        if not _nonempty(rule_id):
            raise HTTPException(422, "task_rules keys must be non-empty string IDs")
        path = f"task_rules.{rule_id}"
        rule = _settings(definition, path, {"trigger", "condition", "action"})
        trigger = _settings(rule["trigger"], f"{path}.trigger", {"kind", "property"}, {"duration_seconds"})
        kind = trigger["kind"]
        if kind == "duration":
            _seconds(trigger.get("duration_seconds"), f"{path}.trigger.duration_seconds")
        elif kind != "occurrence" or "duration_seconds" in trigger:
            raise HTTPException(422, f"{path}.trigger must be occurrence (without duration) or duration")
        prop = trigger["property"]
        if not _nonempty(prop) or prop not in config["properties"]:
            raise HTTPException(422, f"{path}.trigger.property must name a declared property")
        condition = _settings(rule["condition"], f"{path}.condition", {"equals"}, {"requires_no_open_conflict"})
        if not _valid_literal(config["properties"][prop], condition["equals"]):
            raise HTTPException(422, f"{path}.condition.equals must be a scalar matching property {prop!r}")
        if type(condition.get("requires_no_open_conflict", False)) is not bool:
            raise HTTPException(422, f"{path}.condition.requires_no_open_conflict must be a boolean")
        action = _settings(
            rule["action"], f"{path}.action", {"kind", "title", "deadline_seconds"}, {"assignee_role"}
        )
        if action["kind"] != "create_task" or not _nonempty(action["title"]):
            raise HTTPException(422, f"{path}.action requires kind create_task and a non-empty title")
        _seconds(action["deadline_seconds"], f"{path}.action.deadline_seconds")
        if "assignee_role" in action:
            role = action["assignee_role"]
            if not _nonempty(role) or role not in config.get("roles", {}):
                raise HTTPException(422, f"{path}.action.assignee_role must name a declared role")


_HISTORY = """
    SELECT f.subject_id, f.fact_key, f.valid_from, f.value_json,
           c.id, c.corrects_claim_id, c.observed_at, c.recorded_at, c.retracted_at
    FROM fact_versions AS f JOIN claims AS c ON c.id = f.claim_id
    WHERE f.scenario_id = :scenario_id AND f.projection_id = :projection_id
      AND f.property_name = :property AND f.valid_from <= :valid_at AND f.recorded_at <= :known_at
      AND NOT f.withdrawn
"""
_HISTORY_ORDER = " ORDER BY f.subject_id, f.valid_from, f.recorded_at DESC, f.id DESC"
_SCOPE_HISTORY = text(_HISTORY + _HISTORY_ORDER)
_SUBJECT_HISTORY = text(_HISTORY + " AND f.subject_id = :subject_id" + _HISTORY_ORDER)


def _history_winners(rows: Iterator[Mapping], known_at: datetime) -> Iterator[Mapping]:
    # A correction cannot precede its target. Only corrections at this same
    # observation time can change its winner; later ones start a new interval.
    for (_, observed_at), group in groupby(rows, itemgetter("subject_id", "valid_from")):
        first = next(group)
        second = next(group, None)
        if second is None:
            if first["retracted_at"] is None or first["retracted_at"] > known_at:
                yield first
            continue
        evidence = Evidence([first, second, *group])
        for row in evidence.rows:
            if evidence.active(row, observed_at, known_at):
                yield row
                break


def _runs(rows: Iterator[Mapping], expected: Any, valid_at: datetime) -> Iterator[tuple[Mapping, datetime]]:
    start = None
    for row in rows:
        matches = _equal(json.loads(row["value_json"]), expected)
        if start is not None:
            if row["subject_id"] != start["subject_id"]:
                yield start, valid_at
                start = None
            elif not matches:
                yield start, row["valid_from"]
                start = None
        if start is None and matches:
            start = row
    if start is not None:
        yield start, valid_at


_INSERT_TASK = text("""
    INSERT INTO ontology_tasks
        (id, projection_id, scenario_id, rule_id, subject_id, claim_id, title,
         assignee_role, started_at, triggered_at, known_at, due_at)
    VALUES (:id, :projection_id, :scenario_id, :rule_id, :subject_id, :claim_id, :title,
            :assignee_role, :started_at, :triggered_at, :known_at, :due_at)
    ON CONFLICT (projection_id, scenario_id, rule_id, subject_id, started_at) DO NOTHING
""")


def materialize_tasks(
    conn: Connection, rules: dict, *, projection_id: str, scenario_id: str,
    valid_at: datetime, known_at: datetime, subject_id: str | None = None, property_name: str | None = None,
) -> int:
    scope = {"projection_id": projection_id, "scenario_id": scenario_id, "known_at": known_at}
    open_conflicts: dict[str, bool] = {}
    created = 0
    for rule_id, rule in rules.items():
        trigger = rule["trigger"]
        prop = trigger["property"]
        if property_name is not None and prop != property_name:
            continue
        condition = rule["condition"]
        requires_clear = condition.get("requires_no_open_conflict", False)
        duration = timedelta(seconds=trigger["duration_seconds"]) if trigger["kind"] == "duration" else timedelta()
        action = rule["action"]
        deadline = timedelta(seconds=action["deadline_seconds"])
        rows = conn.execute(
            _SCOPE_HISTORY if subject_id is None else _SUBJECT_HISTORY,
            {**scope, "property": prop, "valid_at": valid_at, "subject_id": subject_id},
        ).mappings()
        for start, end in _runs(_history_winners(rows, known_at), condition["equals"], valid_at):
            started_at = start["valid_from"]
            if end - started_at < duration:
                continue
            if requires_clear:
                fact_key = start["fact_key"]
                if fact_key not in open_conflicts:
                    open_conflicts[fact_key] = has_open_conflict(
                        conn, {**scope, "fact_key": fact_key, "valid_at": valid_at},
                    )
                if open_conflicts[fact_key]:
                    continue
            triggered_at = started_at + duration
            try:
                due_at = triggered_at + deadline
            except OverflowError as exc:
                raise HTTPException(422, f"task rule {rule_id!r} produces an out-of-range deadline") from exc
            created += conn.execute(_INSERT_TASK, {
                **scope, "rule_id": rule_id, "subject_id": start["subject_id"], "claim_id": start["id"],
                "title": action["title"], "assignee_role": action.get("assignee_role"), "started_at": started_at,
                "triggered_at": triggered_at, "due_at": due_at, "id": str(uuid4()),
            }).rowcount
    return created


def evaluate_projection_tasks(
    engine: Engine, projection_id: str, scenario_id: str, valid_at: datetime, known_at: datetime,
) -> dict:
    with engine.begin() as conn:
        projection = conn.execute(text("""
            SELECT p.config_version, c.document_json
            FROM projections AS p JOIN ontology_configurations AS c ON c.version = p.config_version
            WHERE p.id = :projection_id
        """), {"projection_id": projection_id}).mappings().one_or_none()
        if projection is None:
            raise HTTPException(404, "projection not found")
        rules = json.loads(projection["document_json"]).get("task_rules", {})
        created = 0
        if rules:
            # Use the same lock as claim submission and conflict resolution.
            scenario = conn.execute(
                text("SELECT id FROM scenarios WHERE id = :id FOR NO KEY UPDATE"), {"id": scenario_id},
            ).scalar_one_or_none()
            if scenario is not None:
                created = materialize_tasks(
                    conn, rules, projection_id=projection_id, scenario_id=scenario_id,
                    valid_at=valid_at, known_at=known_at,
                )
    return {"projection_id": projection_id, "scenario_id": scenario_id, "created": created}


def read_tasks(
    engine: Engine, projection_id: str, scenario_id: str, valid_at: datetime, known_at: datetime,
    due_by: datetime | None,
) -> dict:
    with engine.connect() as conn:
        config_version = conn.execute(text("""
            SELECT config_version FROM projections WHERE id = :projection_id
        """), {"projection_id": projection_id}).scalar_one_or_none()
        if config_version is None:
            raise HTTPException(404, "projection not found")
        rows = conn.execute(text("""
            SELECT id, rule_id, subject_id, claim_id, title, assignee_role,
                   started_at, triggered_at, known_at, due_at
            FROM ontology_tasks
            WHERE projection_id = :projection_id AND scenario_id = :scenario_id
              AND triggered_at <= :valid_at AND known_at <= :known_at
              AND (CAST(:due_by AS timestamptz) IS NULL OR due_at <= :due_by)
            ORDER BY due_at, rule_id, subject_id, started_at
        """), {"projection_id": projection_id, "scenario_id": scenario_id,
               "valid_at": valid_at, "known_at": known_at, "due_by": due_by}).mappings()
        return {"projection_id": projection_id, "scenario_id": scenario_id, "config_version": config_version,
                "observation_time": valid_at, "knowledge_time": known_at, "tasks": [dict(row) for row in rows]}
