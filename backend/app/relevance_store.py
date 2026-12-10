"""Persist and retrieve item relevance independently of claim extraction."""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime
from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import Connection, Engine, text

from . import relevance
from .claims import dumps, iso
from .relevance import POLICY_VERSION

_GRID_REGIONS = {"Flanders": "noord", "Wallonia": "sud"}
_ATTEMPT = """
    SELECT * FROM item_relevance WHERE record_id = :record_id AND input_revision = :input_revision
    AND policy_version = :policy_version
"""


def _grid_scope(region: object) -> str | None:
    return _GRID_REGIONS.get(region) if isinstance(region, str) else None


def _asset_scopes(attributes: dict, identifier: str, kind: str) -> list[str]:
    asset = attributes.get(identifier, {})
    if kind == "station":
        scope = _grid_scope(asset.get("region"))
        return [scope] if scope else []
    if kind != "circuit":
        return []
    scopes = set()
    for field in ("from_station_id", "to_station_id"):
        endpoint_id = asset.get(field)
        station = attributes.get(endpoint_id, {}) if isinstance(endpoint_id, str) else {}
        if station.get("type") != "station" or not (scope := _grid_scope(station.get("region"))):
            return []
        scopes.add(scope)
    return sorted(scopes)


def enqueue(conn: Connection, records: list, config_version: str, refs) -> dict[str, str]:
    municipalities = defaultdict(dict)
    for identifier, attributes in refs.attributes.items():
        town = attributes.get("municipality")
        if isinstance(town, str) and town.strip():
            scope = _grid_scope(attributes.get("region"))
            municipalities[town.strip().casefold()][f"{relevance.MUNICIPALITY_REF_PREFIX}{identifier}"] = (
                [scope] if scope else []
            )
    towns = sorted(municipalities, key=lambda town: (-len(town), town))
    town_matches = (re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, towns)) + r")(?!\w)")
                    if towns else None)

    rows = []
    revisions = {}
    for record in records:
        author = refs.author(record)
        source_role = record.metadata.get("source_role")
        if author["status"] == "resolved":
            [author_id] = author["candidate_ids"]
            source_role = refs.roster_role(record.scenario, author_id) or source_role
        passages = [record.body]
        for field in ("asset", "location", "impact"):
            value = record.metadata.get(field)
            labels = value if isinstance(value, list) else [value]
            passages.extend(label for label in labels if isinstance(label, str))
        references = {}
        for alias, assets in refs.prompt_refs(passages).items():
            matches = {identifier: _asset_scopes(refs.attributes, identifier, kind)
                       for identifier, kind in assets.items() if kind in {"station", "circuit"}}
            if matches:
                references[alias] = matches
        if town_matches:
            for alias in {match for passage in passages for match in town_matches.findall(passage.casefold())}:
                references.setdefault(alias, {}).update(municipalities[alias])
        context = {
            "config_version": config_version,
            "source_attribution": author,
            "source_role": source_role,
            "scope_references": references,
            "grid_regions": _GRID_REGIONS,
        }
        revision = revisions[record.id] = sha256(dumps([record.id, context]).encode()).hexdigest()
        rows.append({"record_id": record.id, "input_revision": revision, "policy_version": POLICY_VERSION,
                     "context": dumps(context)})
    conn.execute(text("""
        INSERT INTO item_relevance (record_id, input_revision, policy_version, context, status)
        VALUES (:record_id, :input_revision, :policy_version, CAST(:context AS jsonb), 'pending')
        ON CONFLICT (record_id, input_revision, policy_version) DO NOTHING
    """), rows)
    return revisions


def _read_item(conn: Connection, identifier: str) -> dict:
    item = conn.execute(text("""
        SELECT id, dataset_id, scenario_id, path, sha256, channel, locator, conversation, body,
               source_time, source_time_text, metadata
        FROM import_records WHERE id = :id
    """), {"id": identifier}).mappings().one_or_none()
    if item is None:
        raise HTTPException(404, "source item not found")
    return {**item, "source_time": iso(item["source_time"])}


def _view(row) -> dict:
    result = row["result"]
    return {
        **row, "requested_at": iso(row["requested_at"]), "evaluated_at": iso(row["evaluated_at"]),
        "result": relevance.with_effective_relevance(result) if result is not None else None,
    }


def latest_for_records(conn: Connection, record_ids: Iterable[str], config_version: str,
                       known_at: datetime | None = None) -> dict[str, dict]:
    ids = sorted(set(record_ids))
    if not ids:
        return {}
    rows = conn.execute(text("""
        WITH requested AS (
            SELECT DISTINCT ON (record_id) record_id, input_revision, policy_version, context, requested_at
            FROM item_relevance
            WHERE record_id = ANY(:ids) AND context->>'config_version' = :version
              AND (CAST(:known_at AS timestamptz) IS NULL OR requested_at <= :known_at)
            ORDER BY record_id, requested_at DESC, policy_version DESC, input_revision DESC
        )
        SELECT a.*, COALESCE(o.status, 'pending') AS status, o.evaluated_at, o.result, o.error
        FROM requested a
        LEFT JOIN LATERAL (
            SELECT evaluated_at, status, result, error
            FROM item_relevance_outcomes
            WHERE record_id = a.record_id AND input_revision = a.input_revision
              AND policy_version = a.policy_version
              AND (CAST(:known_at AS timestamptz) IS NULL OR evaluated_at <= :known_at)
            ORDER BY evaluated_at DESC LIMIT 1
        ) o ON true
    """), {"ids": ids, "version": config_version, "known_at": known_at}).mappings()
    return {row["record_id"]: _view(row) for row in rows}


def public_summary(assessment: dict) -> dict:
    summary = {key: assessment[key] for key in
               ("input_revision", "policy_version", "status", "requested_at", "evaluated_at", "error")}
    summary["result"] = None
    if (result := assessment["result"]) is not None:
        summary["result"] = {
            **{key: result[key] for key in ("affected_scope", "shared_high_impact", "cross_region_safety",
                                            "effective_central", "effective_regional")},
            "teams": {team: {"level": team_result["level"]} for team, team_result in result["teams"].items()},
        }
    return summary


def public_for_claims(conn: Connection, claim_ids: Iterable[str], config_version: str,
                      known_at: datetime | None = None) -> dict[str, dict]:
    ids = sorted(set(claim_ids))
    if not ids:
        return {}
    # A claim's caller-supplied provenance is not proof of an import link.
    links = conn.execute(text("""
        SELECT c.claim_id, min(e.record_id) AS record_id
        FROM import_candidates c JOIN import_extractions e ON e.id = c.extraction_id
        WHERE c.claim_id = ANY(:ids)
          AND (CAST(:known_at AS timestamptz) IS NULL OR e.imported_at <= :known_at)
        GROUP BY c.claim_id HAVING count(DISTINCT e.record_id) = 1
    """), {"ids": ids, "known_at": known_at}).mappings().all()
    assessments = latest_for_records(conn, (link["record_id"] for link in links), config_version, known_at)
    return {link["claim_id"]: public_summary(assessment) for link in links
            if (assessment := assessments.get(link["record_id"])) is not None}


def read(engine: Engine, identifier: str) -> dict:
    with engine.connect() as conn:
        item = _read_item(conn, identifier)
        assessments = conn.execute(text("""
            SELECT * FROM item_relevance WHERE record_id = :id
            ORDER BY requested_at DESC, policy_version DESC, input_revision DESC
        """), {"id": identifier}).mappings().all()
    return {"item": item, "assessments": [_view(row) for row in assessments]}


def read_status(engine: Engine, identifier: str, input_revision: str) -> dict:
    params = {"record_id": identifier, "input_revision": input_revision, "policy_version": POLICY_VERSION}
    with engine.connect() as conn:
        row = conn.execute(text(_ATTEMPT), params).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "relevance input revision not registered for this policy")
    return {key: row[key] for key in ("input_revision", "policy_version", "status", "error")}


def assess(engine: Engine, identifier: str, input_revision: str) -> dict:
    params = {"record_id": identifier, "input_revision": input_revision, "policy_version": POLICY_VERSION}
    with engine.begin() as conn:
        # Keep the committed state readable while one caller evaluates this revision. A dropped connection
        # releases the lock, so the pending or failed attempt remains retryable after a restart.
        row = conn.execute(text(_ATTEMPT + " FOR UPDATE SKIP LOCKED"), params).mappings().one_or_none()
        if row is None:
            current = conn.execute(text(_ATTEMPT), params).mappings().one_or_none()
            if current is None:
                raise HTTPException(404, "relevance input revision not registered for this policy")
            return {**_view(current), "charged_usd": "0"}
        if row["status"] == "completed" or not (api_key := relevance.decisions_key()):
            return {**_view(row), "charged_usd": "0"}
        item = _read_item(conn, identifier)
        result, error, charge = relevance.evaluate(item, row["context"], POLICY_VERSION, api_key)
        row = conn.execute(text("""
            WITH updated AS (
                UPDATE item_relevance
                SET status = :status, result = CAST(:result AS jsonb), error = :error,
                    evaluated_at = GREATEST(clock_timestamp(), requested_at, evaluated_at + interval '1 microsecond')
                WHERE record_id = :record_id AND input_revision = :input_revision AND policy_version = :policy_version
                RETURNING *
            ), recorded AS (
                INSERT INTO item_relevance_outcomes
                    (record_id, input_revision, policy_version, evaluated_at, status, result, error)
                SELECT record_id, input_revision, policy_version, evaluated_at, status, result, error FROM updated
            )
            SELECT * FROM updated
        """), {**params, "status": "failed" if error else "completed",
               "result": dumps(result) if result is not None else None, "error": error}).mappings().one()
    return {**_view(row), "charged_usd": str(charge) if charge is not None else None}
