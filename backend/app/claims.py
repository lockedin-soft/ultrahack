"""Generic scenario-scoped normalized claims and versioned fact projections."""

from __future__ import annotations

import json
import math
import re
import uuid
from datetime import UTC, datetime
from typing import Any

import yaml
from fastapi import HTTPException
from sqlalchemy import Engine, text

from .tasks import materialize_tasks, validate_task_rules


_EXECUTABLE = re.compile(
    r"(?:!!python|__import__|\bimport\b|\bexec\b|\beval\b|\blambda\b|javascript:|<script)",
    re.IGNORECASE,
)
_ALLOWED_CONFIG_KEYS = {"version", "things", "properties", "policies", "roles", "relations", "task_rules"}
_REQUIRED_CONFIG_KEYS = {"version", "things", "properties", "policies"}
_REQUIRED_POLICY_KEYS = {"conflict_window_minutes", "freshness_minutes", "tolerances"}
_ALLOWED_POLICY_KEYS = _REQUIRED_POLICY_KEYS | {"property_overrides"}
_PROPERTY_POLICY_KEYS = {"conflict_window_minutes", "freshness_minutes", "tolerance"}


def utc_now() -> datetime:
    return datetime.now(UTC)


def parse_time(value: Any, field: str) -> datetime:
    if not isinstance(value, str):
        raise HTTPException(422, f"{field} must be an ISO-8601 datetime")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(422, f"{field} must be an ISO-8601 datetime") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise HTTPException(422, f"{field} must include a timezone")
    return parsed.astimezone(UTC)


def iso(value: datetime | None) -> str | None:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z") if value else None


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), sort_keys=True, default=str)


def loads(value: str | None, default: Any = None) -> Any:
    return default if value is None else json.loads(value)


def _walk_strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [item for key, child in value.items() for item in _walk_strings(key) + _walk_strings(child)]
    if isinstance(value, list):
        return [item for child in value for item in _walk_strings(child)]
    return []


def _mapping(value: Any, field: str) -> dict[str, Any]:
    if not isinstance(value, dict) or not all(isinstance(key, str) for key in value):
        raise HTTPException(422, f"{field} must be a mapping with string keys")
    return value


def _policy_number(value: Any, field: str) -> None:
    if not (
        type(value) is int and value >= 0
        or type(value) is float and math.isfinite(value) and value >= 0
    ):
        raise HTTPException(422, f"{field} must be a finite non-negative number")


def _validate_policies(policies: dict[str, Any], properties: dict[str, Any]) -> None:
    missing = _REQUIRED_POLICY_KEYS - policies.keys()
    unknown = policies.keys() - _ALLOWED_POLICY_KEYS
    if missing:
        raise HTTPException(422, f"policies are missing required settings: {sorted(missing)}")
    if unknown:
        raise HTTPException(422, f"unsupported policy settings: {sorted(unknown)}")
    _policy_number(policies["conflict_window_minutes"], "policies.conflict_window_minutes")
    for key in ("freshness_minutes", "tolerances", "property_overrides"):
        for name, value in _mapping(policies.get(key, {}), f"policies.{key}").items():
            field = f"policies.{key}.{name}"
            if name not in properties:
                raise HTTPException(422, f"{field} refers to an undeclared property")
            if key != "property_overrides":
                _policy_number(value, field)
                continue
            for setting, override in _mapping(value, field).items():
                if setting not in _PROPERTY_POLICY_KEYS:
                    raise HTTPException(422, f"unsupported policy setting {field}.{setting}")
                _policy_number(override, f"{field}.{setting}")


class _DeclarativeLoader(yaml.SafeLoader):
    def compose_node(self, parent, index):
        if self.check_event(yaml.AliasEvent):
            raise yaml.YAMLError("YAML aliases are unsupported")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        if not isinstance(node, yaml.MappingNode):
            raise yaml.YAMLError("YAML mapping tag requires a mapping")
        if any(key.tag == "tag:yaml.org,2002:merge" for key, _ in node.value):
            raise yaml.YAMLError("YAML merge keys are unsupported")
        mapping = super().construct_mapping(node, deep=deep)
        if len(mapping) != len(node.value):
            raise yaml.YAMLError("duplicate YAML mapping key")
        return mapping


def validate_yaml(yaml_text: str) -> tuple[str, dict[str, Any]]:
    if not isinstance(yaml_text, str) or not yaml_text.strip():
        raise HTTPException(422, "yaml must be a non-empty declarative YAML document")
    if _EXECUTABLE.search(yaml_text):
        raise HTTPException(422, "executable YAML constructs are not allowed")
    try:
        document = _mapping(yaml.load(yaml_text, Loader=_DeclarativeLoader), "configuration")
    except yaml.YAMLError as exc:
        raise HTTPException(422, f"invalid YAML: {exc}") from exc
    missing = _REQUIRED_CONFIG_KEYS - set(document)
    unknown = set(document) - _ALLOWED_CONFIG_KEYS
    if missing:
        raise HTTPException(422, f"configuration is missing required settings: {sorted(missing)}")
    if unknown:
        raise HTTPException(422, f"unsupported configuration settings: {sorted(unknown)}")
    if not isinstance(document["version"], str) or not document["version"].strip():
        raise HTTPException(422, "configuration version must be a non-empty string")
    for key in ("things", "roles", "relations"):
        for name, definition in _mapping(document.get(key, {}), key).items():
            _mapping(definition, f"{key}.{name}")
    properties = _mapping(document["properties"], "properties")
    _validate_policies(_mapping(document["policies"], "policies"), properties)
    for name, definition in properties.items():
        definition = _mapping(definition, f"properties.{name}")
        if set(definition) - {"datatype", "values", "unit", "freshness_minutes", "tolerance"}:
            raise HTTPException(422, f"unsupported settings for property {name!r}")
        if not isinstance(definition.get("datatype"), str):
            raise HTTPException(422, f"property {name!r} is missing datatype")
        if definition["datatype"] not in {"text", "string", "number", "boolean", "enum", "datetime", "json"}:
            raise HTTPException(422, f"unsupported datatype for property {name!r}")
        if definition["datatype"] == "enum" and not isinstance(definition.get("values"), list):
            raise HTTPException(422, f"enum property {name!r} is missing values")
        for key in ("freshness_minutes", "tolerance"):
            if key in definition:
                _policy_number(definition[key], f"properties.{name}.{key}")
    for string in _walk_strings(document):
        if _EXECUTABLE.search(string):
            raise HTTPException(422, "executable YAML constructs are not allowed")
    validate_task_rules(document)
    return document["version"], document


def _config(engine: Engine, version: str) -> dict[str, Any]:
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT version, document_json FROM ontology_configurations WHERE version = :version"),
            {"version": version},
        ).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, f"configuration {version!r} was not found")
    return {"version": row["version"], **loads(row["document_json"]) }


def load_configuration(engine: Engine, yaml_text: str, requested_version: str | None = None) -> dict[str, Any]:
    version, document = validate_yaml(yaml_text)
    if requested_version is not None and requested_version != version:
        raise HTTPException(422, "requested config_version does not match YAML version")
    created = utc_now()
    projection_id = str(uuid.uuid4())
    with engine.begin() as conn:
        exists = conn.execute(
            text("SELECT 1 FROM ontology_configurations WHERE version = :version"), {"version": version}
        ).first()
        if exists:
            raise HTTPException(409, f"configuration {version!r} already exists; use rebuild for a new projection")
        conn.execute(
            text("""
                INSERT INTO ontology_configurations(version, yaml_text, document_json, created_at)
                VALUES (:version, :yaml_text, :document_json, :created_at)
            """),
            {"version": version, "yaml_text": yaml_text, "document_json": dumps(document), "created_at": created},
        )
        conn.execute(
            text("""
                INSERT INTO projections(id, config_version, reason, created_at)
                VALUES (:id, :config_version, :reason, :created_at)
            """),
            {"id": projection_id, "config_version": version, "reason": "initial", "created_at": created},
        )
    return {"config_version": version, "projection_id": projection_id, "configuration": document}


def latest_projection(engine: Engine, config_version: str) -> str:
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT id FROM projections WHERE config_version = :version ORDER BY created_at DESC, id DESC LIMIT 1"),
            {"version": config_version},
        ).first()
    if row is None:
        raise HTTPException(404, f"no projection exists for configuration {config_version!r}")
    return row[0]


def _claim_value_matches(definition: dict[str, Any], value: Any) -> bool:
    match definition["datatype"]:
        case "text" | "string" | "datetime":
            return isinstance(value, str)
        case "number":
            return type(value) in (int, float)
        case "boolean":
            return isinstance(value, bool)
        case "enum":
            return value in definition["values"]
        case "json":
            return True
        case _:
            return False


def _validate_claim_value(config: dict[str, Any], property_name: str, value: Any) -> None:
    definition = config["properties"].get(property_name)
    if definition is None:
        raise HTTPException(422, f"property {property_name!r} is not declared by configuration")
    if not _claim_value_matches(definition, value):
        raise HTTPException(422, f"value does not match datatype for property {property_name!r}")


def _subject_reference(body: dict[str, Any]) -> str:
    value = body.get("subject_ref", body.get("subject_reference", body.get("subject_id", body.get("subject"))))
    if isinstance(value, dict):
        value = value.get("reference", value.get("id", value.get("key")))
    if not isinstance(value, str) or not value:
        raise HTTPException(422, "subject_ref is required")
    return value


def _resolve_reference(conn: Any, config_version: str, reference: str) -> tuple[str | None, str, list[str]]:
    rows = conn.execute(
        text("""
            SELECT record_id, reference_id, aliases_json
            FROM reference_records
            WHERE config_version = :config_version
        """),
        {"config_version": config_version},
    ).mappings().all()
    matches: list[str] = []
    for row in rows:
        aliases = loads(row["aliases_json"], [])
        if reference in {row["record_id"], row["reference_id"], *aliases}:
            matches.append(row["record_id"])
    if len(matches) == 1:
        return matches[0], "resolved", matches
    if matches:
        return None, "ambiguous", matches
    return None, "unmatched", []


def add_reference_records(engine: Engine, body: dict[str, Any]) -> dict[str, Any]:
    config_version = body.get("config_version")
    records = body.get("records")
    if not isinstance(config_version, str) or not isinstance(records, list):
        raise HTTPException(422, "config_version and records are required")
    _config(engine, config_version)
    inserted: list[dict[str, Any]] = []
    with engine.begin() as conn:
        for record in records:
            if not isinstance(record, dict):
                raise HTTPException(422, "each reference record must be a mapping")
            record_id = record.get("id", record.get("record_id"))
            reference_id = record.get("reference", record.get("reference_id", record_id))
            if not isinstance(record_id, str) or not record_id or not isinstance(reference_id, str):
                raise HTTPException(422, "reference records require string id and reference")
            aliases = record.get("aliases", [])
            if not isinstance(aliases, list) or not all(isinstance(item, str) for item in aliases):
                raise HTTPException(422, "reference aliases must be a list of strings")
            conn.execute(
                text("""
                    INSERT INTO reference_records
                        (config_version, record_id, reference_id, record_type, aliases_json, attributes_json, created_at)
                    VALUES (:config_version, :record_id, :reference_id, :record_type, :aliases_json, :attributes_json, :created_at)
                """),
                {
                    "config_version": config_version,
                    "record_id": record_id,
                    "reference_id": reference_id,
                    "record_type": record.get("type", "unknown"),
                    "aliases_json": dumps(aliases),
                    "attributes_json": dumps(record),
                    "created_at": utc_now(),
                },
            )
            inserted.append(record)
    return {"config_version": config_version, "loaded": len(inserted), "records": inserted}


def _claim_response(row: Any, known_at: datetime | None = None) -> dict[str, Any]:
    retracted_at = row["retracted_at"]
    if retracted_at is not None and known_at is not None and retracted_at > known_at:
        retracted_at = None
    return {
        "id": row["id"],
        "scenario_id": row["scenario_id"],
        "config_version": row["config_version"],
        "projection_id": row["projection_id"],
        "subject_ref": row["subject_ref"],
        "subject_id": row["resolved_subject_id"],
        "resolution": row["resolution_status"],
        "candidate_ids": loads(row["candidate_ids_json"], []),
        "property": row["property_name"],
        "value": loads(row["value_json"]),
        "source_id": row["source_id"],
        "observed_at": iso(row["observed_at"]),
        "known_at": iso(row["recorded_at"]),
        "retracted_at": iso(retracted_at),
        "provenance": loads(row["provenance_json"], {}),
    }


def submit_claim(engine: Engine, body: dict[str, Any]) -> dict[str, Any]:
    scenario_id = body.get("scenario_id")
    config_version = body.get("config_version")
    property_name = body.get("property", body.get("property_name"))
    if not isinstance(scenario_id, str) or not scenario_id:
        raise HTTPException(422, "scenario_id is required")
    if not isinstance(config_version, str) or not config_version:
        raise HTTPException(422, "config_version is required")
    if not isinstance(property_name, str) or not property_name:
        raise HTTPException(422, "property is required")
    config = _config(engine, config_version)
    _validate_claim_value(config, property_name, body.get("value"))
    subject_ref = _subject_reference(body)
    observed_at = parse_time(body.get("observed_at"), "observed_at")
    recorded_value = body.get("recorded_at", body.get("knowledge_at"))
    recorded_at = parse_time(recorded_value, "recorded_at") if recorded_value else utc_now()
    if recorded_at < observed_at and recorded_value is None:
        recorded_at = observed_at
    claim_id = str(body.get("id") or uuid.uuid4())
    projection_id = body.get("projection_id") or latest_projection(engine, config_version)
    source_id = body.get("source_id", body.get("source", "unknown"))
    if not isinstance(source_id, str) or not source_id:
        raise HTTPException(422, "source_id must be a non-empty string")
    with engine.begin() as conn:
        projection = conn.execute(
            text("SELECT config_version FROM projections WHERE id = :id"), {"id": projection_id}
        ).first()
        if projection is None or projection[0] != config_version:
            raise HTTPException(422, "projection_id does not belong to config_version")
        conn.execute(
            text("INSERT INTO scenarios(id, created_at) VALUES (:id, :created_at) ON CONFLICT (id) DO NOTHING"),
            {"id": scenario_id, "created_at": utc_now()},
        )
        resolved_id, resolution, candidates = _resolve_reference(conn, config_version, subject_ref)
        conn.execute(
            text("""
                INSERT INTO claims
                  (id, scenario_id, config_version, projection_id, subject_ref, resolved_subject_id,
                   resolution_status, candidate_ids_json, property_name, value_json, observed_at, recorded_at,
                   source_id, provenance_json, retracted_at, retraction_reason)
                VALUES
                  (:id, :scenario_id, :config_version, :projection_id, :subject_ref, :resolved_subject_id,
                   :resolution_status, :candidate_ids_json, :property_name, :value_json, :observed_at, :recorded_at,
                   :source_id, :provenance_json, NULL, NULL)
            """),
            {
                "id": claim_id,
                "scenario_id": scenario_id,
                "config_version": config_version,
                "projection_id": projection_id,
                "subject_ref": subject_ref,
                "resolved_subject_id": resolved_id,
                "resolution_status": resolution,
                "candidate_ids_json": dumps(candidates),
                "property_name": property_name,
                "value_json": dumps(body.get("value")),
                "observed_at": observed_at,
                "recorded_at": recorded_at,
                "source_id": source_id,
                "provenance_json": dumps(body.get("provenance", {"source_id": source_id})),
            },
        )
        if resolved_id is not None:
            conn.execute(
                text("""
                    INSERT INTO fact_versions
                      (projection_id, scenario_id, fact_key, subject_id, property_name, value_json,
                       valid_from, recorded_at, withdrawn, claim_id, label)
                    VALUES (:projection_id, :scenario_id, :fact_key, :subject_id, :property_name, :value_json,
                            :valid_from, :recorded_at, FALSE, :claim_id, :label)
                """),
                {
                    "projection_id": projection_id,
                    "scenario_id": scenario_id,
                    "fact_key": f"{resolved_id}.{property_name}",
                    "subject_id": resolved_id,
                    "property_name": property_name,
                    "value_json": dumps(body.get("value")),
                    "valid_from": observed_at,
                    "recorded_at": recorded_at,
                    "claim_id": claim_id,
                    "label": "reported",
                },
            )
            if rules := config.get("task_rules"):
                materialize_tasks(
                    conn, rules, projection_id=projection_id, scenario_id=scenario_id,
                    valid_at=observed_at, known_at=recorded_at, subject_id=resolved_id, property_name=property_name,
                )
        row = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one()
    return {"claim": _claim_response(row), "fact_key": f"{resolved_id}.{property_name}" if resolved_id else None}


def _visible_evidence(conn: Any, params: dict[str, Any]) -> list[dict[str, Any]]:
    rows = conn.execute(
        text("""
            SELECT c.* FROM claims AS c
            WHERE c.scenario_id = :scenario_id
              AND c.observed_at <= :valid_at AND c.recorded_at <= :known_at
              AND EXISTS (
                  SELECT 1 FROM fact_versions AS f
                  WHERE f.claim_id = c.id AND f.projection_id = :projection_id
                    AND f.scenario_id = :scenario_id AND f.fact_key = :fact_key
                    AND f.valid_from <= :valid_at AND f.recorded_at <= :known_at
                    AND NOT f.withdrawn
              )
            ORDER BY c.observed_at, c.recorded_at, c.id
        """),
        params,
    ).mappings()
    return [_claim_response(row, params["known_at"]) for row in rows]


def read_fact(engine: Engine, fact_key: str, scenario_id: str, valid_at: datetime, known_at: datetime, projection_id: str | None) -> dict[str, Any]:
    with engine.connect() as conn:
        if not projection_id:
            projection_id = conn.execute(
                text("""
                    SELECT COALESCE(
                        (SELECT p.id FROM projections AS p
                         WHERE p.created_at <= :known_at AND EXISTS (
                             SELECT 1 FROM fact_versions AS f
                             WHERE f.projection_id = p.id AND f.scenario_id = :scenario_id
                               AND f.recorded_at <= :known_at
                         )
                         ORDER BY p.created_at DESC, p.id DESC LIMIT 1),
                        (SELECT id FROM projections ORDER BY created_at, id LIMIT 1)
                    )
                """),
                {"scenario_id": scenario_id, "known_at": known_at},
            ).scalar_one()
            if projection_id is None:
                raise HTTPException(404, "no projections exist")
        params = {
            "projection_id": projection_id, "scenario_id": scenario_id, "fact_key": fact_key,
            "valid_at": valid_at, "known_at": known_at,
        }
        row = conn.execute(
            text("""
                SELECT f.* FROM fact_versions AS f JOIN claims AS c ON c.id = f.claim_id
                WHERE f.projection_id = :projection_id AND f.scenario_id = :scenario_id AND f.fact_key = :fact_key
                  AND f.valid_from <= :valid_at AND f.recorded_at <= :known_at
                  AND NOT f.withdrawn AND (c.retracted_at IS NULL OR c.retracted_at > :known_at)
                ORDER BY f.valid_from DESC, f.recorded_at DESC, f.id DESC
                LIMIT 1
            """),
            params,
        ).mappings().one_or_none()
        projection = conn.execute(
            text("SELECT config_version FROM projections WHERE id = :projection_id"),
            {"projection_id": projection_id},
        ).first()
        evidence = _visible_evidence(conn, params)
    if projection is None:
        raise HTTPException(404, "projection not found")
    return {
        "fact_key": fact_key,
        "scenario_id": scenario_id,
        "projection_id": projection_id,
        "config_version": projection[0],
        "fact": None if row is None else {
            "value": loads(row["value_json"]),
            "subject_id": row["subject_id"],
            "property": row["property_name"],
            "observed_at": iso(row["valid_from"]),
            "known_at": iso(row["recorded_at"]),
            "configuration_version": projection[0],
            "label": row["label"],
            "claim_id": row["claim_id"],
        },
        "evidence": evidence,
        "observation_time": iso(valid_at),
        "knowledge_time": iso(known_at),
    }


def get_claim(engine: Engine, claim_id: str) -> dict[str, Any]:
    with engine.connect() as conn:
        row = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "claim not found")
    return _claim_response(row)


def retract_claim(engine: Engine, claim_id: str, reason: str | None) -> dict[str, Any]:
    at = utc_now()
    with engine.begin() as conn:
        updated = conn.execute(
            text("""
                UPDATE claims SET retracted_at = :at, retraction_reason = :reason
                WHERE id = :id AND retracted_at IS NULL
                RETURNING *
            """),
            {"at": at, "reason": reason, "id": claim_id},
        ).mappings().one_or_none()
        if updated is None:
            row = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one_or_none()
            if row is None:
                raise HTTPException(404, "claim not found")
            return {"claim": _claim_response(row), "already_retracted": True}
    return {"claim": _claim_response(updated), "retracted": True}


def rebuild(engine: Engine, body: dict[str, Any]) -> dict[str, Any]:
    config_version = body.get("config_version")
    if not isinstance(config_version, str):
        raise HTTPException(422, "config_version is required")
    config = _config(engine, config_version)
    properties = config["properties"]
    rules = config.get("task_rules", {})
    source_version = body.get("source_config_version", config_version)
    if not isinstance(source_version, str):
        raise HTTPException(422, "source_config_version must be a string")
    _config(engine, source_version)
    scenario_id = body.get("scenario_id")
    if scenario_id is not None and (not isinstance(scenario_id, str) or not scenario_id):
        raise HTTPException(422, "scenario_id must be a non-empty string")
    projection_id = str(uuid.uuid4())
    created = utc_now()
    rebuilt_claims = 0
    task_scenarios: set[str] = set()
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO projections(id, config_version, reason, created_at) VALUES (:id, :version, :reason, :created_at)"),
            {"id": projection_id, "version": config_version, "reason": body.get("reason", "explicit rebuild"), "created_at": created},
        )
        claims = conn.execute(
            text("""
                SELECT * FROM claims
                WHERE config_version = :version AND retracted_at IS NULL AND resolved_subject_id IS NOT NULL
                  AND (CAST(:scenario_id AS VARCHAR) IS NULL OR scenario_id = :scenario_id)
                ORDER BY recorded_at, observed_at, id
            """),
            {"version": source_version, "scenario_id": scenario_id},
        ).mappings()
        for claim in claims:
            definition = properties.get(claim["property_name"])
            if definition is None or not _claim_value_matches(definition, loads(claim["value_json"])):
                continue
            conn.execute(
                text("""
                    INSERT INTO fact_versions
                      (projection_id, scenario_id, fact_key, subject_id, property_name, value_json,
                       valid_from, recorded_at, withdrawn, claim_id, label)
                    VALUES (:projection_id, :scenario_id, :fact_key, :subject_id, :property_name, :value_json,
                            :valid_from, :recorded_at, FALSE, :claim_id, :label)
                """),
                {
                    "projection_id": projection_id, "scenario_id": claim["scenario_id"],
                    "fact_key": f"{claim['resolved_subject_id']}.{claim['property_name']}",
                    "subject_id": claim["resolved_subject_id"], "property_name": claim["property_name"],
                    "value_json": claim["value_json"], "valid_from": claim["observed_at"],
                    "recorded_at": claim["recorded_at"], "withdrawn": False, "claim_id": claim["id"], "label": "reported",
                },
            )
            rebuilt_claims += 1
            if rules:
                task_scenarios.add(claim["scenario_id"])
        for task_scenario in task_scenarios:
            materialize_tasks(
                conn, rules, projection_id=projection_id, scenario_id=task_scenario,
                valid_at=created, known_at=created,
            )
    return {
        "projection_id": projection_id,
        "config_version": config_version,
        "source_config_version": source_version,
        "rebuilt_claims": rebuilt_claims,
    }


def parse_query_time(value: str | None, field: str, fallback: datetime) -> datetime:
    return parse_time(value, field) if value else fallback
