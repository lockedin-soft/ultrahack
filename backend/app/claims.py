"""Generic scenario-scoped normalized claims and versioned fact projections."""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime
from typing import Any

import yaml
from fastapi import HTTPException
from sqlalchemy import Engine, text


_EXECUTABLE = re.compile(
    r"(?:!!python|__import__|\bimport\b|\bexec\b|\beval\b|\blambda\b|javascript:|<script)",
    re.IGNORECASE,
)
_ALLOWED_CONFIG_KEYS = {"version", "things", "properties", "policies", "roles", "relations"}
_REQUIRED_CONFIG_KEYS = {"version", "things", "properties", "policies"}
_REQUIRED_POLICY_KEYS = {"conflict_window_minutes", "freshness_minutes", "tolerances"}
_ALLOWED_POLICY_KEYS = _REQUIRED_POLICY_KEYS | {"property_overrides"}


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


def validate_yaml(yaml_text: str) -> tuple[str, dict[str, Any]]:
    if not isinstance(yaml_text, str) or not yaml_text.strip():
        raise HTTPException(422, "yaml must be a non-empty declarative YAML document")
    if _EXECUTABLE.search(yaml_text):
        raise HTTPException(422, "executable YAML constructs are not allowed")
    try:
        document = yaml.safe_load(yaml_text)
    except yaml.YAMLError as exc:
        raise HTTPException(422, f"invalid YAML: {exc}") from exc
    if not isinstance(document, dict):
        raise HTTPException(422, "configuration must be a YAML mapping")
    missing = _REQUIRED_CONFIG_KEYS - set(document)
    unknown = set(document) - _ALLOWED_CONFIG_KEYS
    if missing:
        raise HTTPException(422, f"configuration is missing required settings: {sorted(missing)}")
    if unknown:
        raise HTTPException(422, f"unsupported configuration settings: {sorted(unknown)}")
    if not isinstance(document["version"], str) or not document["version"].strip():
        raise HTTPException(422, "configuration version must be a non-empty string")
    for key in ("things", "properties", "policies"):
        if not isinstance(document[key], dict):
            raise HTTPException(422, f"{key} must be a mapping")
    policy_keys = set(document["policies"])
    missing_policy = _REQUIRED_POLICY_KEYS - policy_keys
    unsupported_policy = policy_keys - _ALLOWED_POLICY_KEYS
    if missing_policy:
        raise HTTPException(422, f"policies are missing required settings: {sorted(missing_policy)}")
    if unsupported_policy:
        raise HTTPException(422, f"unsupported policy settings: {sorted(unsupported_policy)}")
    if "property_overrides" in document["policies"] and not isinstance(document["policies"]["property_overrides"], dict):
        raise HTTPException(422, "property_overrides must be a mapping")
    for name, definition in document["properties"].items():
        if not isinstance(name, str) or not isinstance(definition, dict):
            raise HTTPException(422, "each property definition must be a mapping")
        if set(definition) - {"datatype", "values", "unit", "freshness_minutes", "tolerance"}:
            raise HTTPException(422, f"unsupported settings for property {name!r}")
        if not isinstance(definition.get("datatype"), str):
            raise HTTPException(422, f"property {name!r} is missing datatype")
        if definition["datatype"] not in {"text", "string", "number", "boolean", "enum", "datetime", "json"}:
            raise HTTPException(422, f"unsupported datatype for property {name!r}")
        if definition["datatype"] == "enum" and not isinstance(definition.get("values"), list):
            raise HTTPException(422, f"enum property {name!r} is missing values")
    for string in _walk_strings(document):
        if _EXECUTABLE.search(string):
            raise HTTPException(422, "executable YAML constructs are not allowed")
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


def _validate_claim_value(config: dict[str, Any], property_name: str, value: Any) -> None:
    definition = config["properties"].get(property_name)
    if definition is None:
        raise HTTPException(422, f"property {property_name!r} is not declared by configuration")
    datatype = definition["datatype"]
    valid = {
        "text": isinstance(value, str),
        "string": isinstance(value, str),
        "number": isinstance(value, (int, float)) and not isinstance(value, bool),
        "boolean": isinstance(value, bool),
        "enum": value in definition.get("values", []),
        "datetime": isinstance(value, str),
        "json": True,
    }[datatype]
    if not valid:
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


def _claim_response(row: Any) -> dict[str, Any]:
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
        "retracted_at": iso(row["retracted_at"]),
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
                    "withdrawn": False,
                    "claim_id": claim_id,
                    "label": "reported",
                },
            )
        row = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one()
    return {"claim": _claim_response(row), "fact_key": f"{resolved_id}.{property_name}" if resolved_id else None}


def _visible_evidence(conn: Any, scenario_id: str, fact_key: str, valid_at: datetime, known_at: datetime) -> list[dict[str, Any]]:
    rows = conn.execute(
        text("""
            SELECT * FROM claims
            WHERE scenario_id = :scenario_id
              AND resolved_subject_id IS NOT NULL
              AND resolved_subject_id || '.' || property_name = :fact_key
              AND observed_at <= :valid_at AND recorded_at <= :known_at
            ORDER BY observed_at, recorded_at, id
        """),
        {"scenario_id": scenario_id, "fact_key": fact_key, "valid_at": valid_at, "known_at": known_at},
    ).mappings().all()
    return [_claim_response(row) for row in rows]


def read_fact(engine: Engine, fact_key: str, scenario_id: str, valid_at: datetime, known_at: datetime, projection_id: str | None) -> dict[str, Any]:
    if not projection_id:
        with engine.connect() as conn:
            row = conn.execute(
                text("SELECT id FROM projections ORDER BY created_at DESC, id DESC LIMIT 1")
            ).first()
        if row is None:
            raise HTTPException(404, "no projections exist")
        projection_id = row[0]
    with engine.connect() as conn:
        row = conn.execute(
            text("""
                SELECT * FROM fact_versions
                WHERE projection_id = :projection_id AND scenario_id = :scenario_id AND fact_key = :fact_key
                  AND valid_from <= :valid_at AND recorded_at <= :known_at
                ORDER BY valid_from DESC, recorded_at DESC, id DESC
                LIMIT 1
            """),
            {"projection_id": projection_id, "scenario_id": scenario_id, "fact_key": fact_key, "valid_at": valid_at, "known_at": known_at},
        ).mappings().one_or_none()
        projection = conn.execute(
            text("SELECT config_version FROM projections WHERE id = :projection_id"),
            {"projection_id": projection_id},
        ).first()
        evidence = _visible_evidence(conn, scenario_id, fact_key, valid_at, known_at)
    if projection is None:
        raise HTTPException(404, "projection not found")
    return {
        "fact_key": fact_key,
        "scenario_id": scenario_id,
        "projection_id": projection_id,
        "config_version": projection[0],
        "fact": None if row is None or row["withdrawn"] else {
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
        row = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one_or_none()
        if row is None:
            raise HTTPException(404, "claim not found")
        if row["retracted_at"] is not None:
            return {"claim": _claim_response(row), "already_retracted": True}
        conn.execute(
            text("UPDATE claims SET retracted_at = :at, retraction_reason = :reason WHERE id = :id"),
            {"at": at, "reason": reason, "id": claim_id},
        )
        if row["resolved_subject_id"] is not None:
            key = f"{row['resolved_subject_id']}.{row['property_name']}"
            replacement = conn.execute(
                text("""
                    SELECT * FROM claims
                    WHERE scenario_id = :scenario_id AND projection_id = :projection_id
                      AND resolved_subject_id = :subject_id AND property_name = :property_name
                      AND retracted_at IS NULL AND recorded_at <= :at
                    ORDER BY observed_at DESC, recorded_at DESC, id DESC LIMIT 1
                """),
                {"scenario_id": row["scenario_id"], "projection_id": row["projection_id"], "subject_id": row["resolved_subject_id"], "property_name": row["property_name"], "at": at},
            ).mappings().one_or_none()
            conn.execute(
                text("""
                    INSERT INTO fact_versions
                      (projection_id, scenario_id, fact_key, subject_id, property_name, value_json,
                       valid_from, recorded_at, withdrawn, claim_id, label)
                    VALUES (:projection_id, :scenario_id, :fact_key, :subject_id, :property_name, :value_json,
                            :valid_from, :recorded_at, :withdrawn, :claim_id, :label)
                """),
                {
                    "projection_id": row["projection_id"], "scenario_id": row["scenario_id"], "fact_key": key,
                    "subject_id": row["resolved_subject_id"], "property_name": row["property_name"],
                    "value_json": dumps(loads(replacement["value_json"]) if replacement else None),
                    "valid_from": replacement["observed_at"] if replacement else row["observed_at"],
                    "recorded_at": at, "withdrawn": replacement is None,
                    "claim_id": replacement["id"] if replacement else claim_id, "label": "reported" if replacement else "retracted",
                },
            )
        updated = conn.execute(text("SELECT * FROM claims WHERE id = :id"), {"id": claim_id}).mappings().one()
    return {"claim": _claim_response(updated), "retracted": True}


def rebuild(engine: Engine, body: dict[str, Any]) -> dict[str, Any]:
    config_version = body.get("config_version")
    if not isinstance(config_version, str):
        raise HTTPException(422, "config_version is required")
    _config(engine, config_version)
    source_version = body.get("source_config_version", config_version)
    if not isinstance(source_version, str):
        raise HTTPException(422, "source_config_version must be a string")
    _config(engine, source_version)
    projection_id = str(uuid.uuid4())
    created = utc_now()
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO projections(id, config_version, reason, created_at) VALUES (:id, :version, :reason, :created_at)"),
            {"id": projection_id, "version": config_version, "reason": body.get("reason", "explicit rebuild"), "created_at": created},
        )
        claims = conn.execute(
            text("""
                SELECT * FROM claims
                WHERE config_version = :version AND retracted_at IS NULL AND resolved_subject_id IS NOT NULL
                  AND (:scenario_id IS NULL OR scenario_id = :scenario_id)
                ORDER BY recorded_at, observed_at, id
            """),
            {"version": source_version, "scenario_id": body.get("scenario_id")},
        ).mappings().all()
        for claim in claims:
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
    return {
        "projection_id": projection_id,
        "config_version": config_version,
        "source_config_version": source_version,
        "rebuilt_claims": len(claims),
    }


def parse_query_time(value: str | None, field: str, fallback: datetime) -> datetime:
    return parse_time(value, field) if value else fallback
