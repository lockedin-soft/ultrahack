"""Find ledger claims whose validated citations fall within a topic passage."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from .claims import loads

_CITED_CLAIMS = text("""
    SELECT c.*, f.fact_key, f.valid_from, f.id AS fact_version_id
    FROM fact_versions f JOIN claims c ON c.id = f.claim_id
    WHERE f.scenario_id = :scenario_id AND f.projection_id = :projection_id
      AND f.valid_from <= :valid_at AND f.recorded_at <= :known_at AND NOT f.withdrawn
      AND c.provenance_json::jsonb #>> '{citation,record_id}' = ANY(:record_ids)
    ORDER BY f.valid_from, f.recorded_at, c.id
""")


def cited_claims(conn: Connection, scope: dict, record_ids: list[str]):
    return conn.execute(_CITED_CLAIMS, {**scope, "record_ids": record_ids}).mappings().all() if record_ids else []


def passage_claims(source: dict, rows: list) -> list:
    matches = []
    for row in rows:
        quote = loads(row["provenance_json"], {}).get("citation", {})
        if not isinstance(quote, dict):
            continue
        start, end = quote.get("start"), quote.get("end")
        if (quote.get("record_id") == source["record_id"] and type(start) is int and type(end) is int
                and source["start"] <= start < end <= source["end"]
                and source["quote"][start - source["start"]:end - source["start"]] == quote.get("quote")):
            matches.append(row)
    return list({row["id"]: row for row in matches}.values())
