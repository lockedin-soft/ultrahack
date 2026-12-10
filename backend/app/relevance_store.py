"""Persist and retrieve item relevance independently of claim extraction."""

from __future__ import annotations

import re
from collections import defaultdict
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


def _asset_scopes(attributes: dict, identifier: str, kind: str) -> list[str]:
    asset = attributes.get(identifier, {})
    if kind == "station":
        regions = [asset.get("region")]
    elif kind == "circuit":
        endpoints = (asset.get("from_station_id"), asset.get("to_station_id"))
        regions = [attributes.get(endpoint, {}).get("region") for endpoint in endpoints if isinstance(endpoint, str)]
    else:
        return []
    return sorted({_GRID_REGIONS[region] for region in regions if isinstance(region, str) and region in _GRID_REGIONS})


def enqueue(conn: Connection, records: list, config_version: str, refs) -> dict[str, str]:
    municipalities = defaultdict(set)
    for attributes in refs.attributes.values():
        town = attributes.get("municipality")
        region = attributes.get("region")
        if isinstance(town, str) and town.strip() and isinstance(region, str) and region in _GRID_REGIONS:
            municipalities[town.strip().casefold()].add(_GRID_REGIONS[region])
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
        for field in ("asset", "location"):
            value = record.metadata.get(field)
            labels = value if isinstance(value, list) else [value]
            passages.extend(label for label in labels if isinstance(label, str))
        references = {}
        for alias, assets in refs.prompt_refs(passages).items():
            matches = {identifier: _asset_scopes(refs.attributes, identifier, kind)
                       for identifier, kind in assets.items() if kind in {"station", "circuit"}}
            if any(matches.values()):
                references[alias] = matches
        if town_matches:
            for alias in {match for passage in passages for match in town_matches.findall(passage.casefold())}:
                references.setdefault(alias, {})["municipality"] = sorted(municipalities[alias])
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
            UPDATE item_relevance
            SET status = :status, result = CAST(:result AS jsonb), error = :error, evaluated_at = clock_timestamp()
            WHERE record_id = :record_id AND input_revision = :input_revision AND policy_version = :policy_version
            RETURNING *
        """), {**params, "status": "failed" if error else "completed",
               "result": dumps(result) if result is not None else None, "error": error}).mappings().one()
    return {**_view(row), "charged_usd": str(charge) if charge is not None else None}
