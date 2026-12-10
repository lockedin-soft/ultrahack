"""Reconcile trip-time disagreements from stored reports in one replay projection."""

import argparse
from datetime import UTC, datetime
import json

from sqlalchemy import Engine, text

from .app.claims import persist_conflict_pairs
from .app.conflicts import reported_evidence_by_key, trip_time_candidates


def backfill(engine: Engine, scenario: str, projection: str, *, apply: bool = False) -> dict[str, int]:
    scope = {"scenario_id": scenario, "projection_id": projection}
    horizon = datetime.max.replace(tzinfo=UTC)
    with engine.begin() as conn:
        lock = " FOR NO KEY UPDATE" if apply else ""
        conn.execute(text("SELECT id FROM scenarios WHERE id = :scenario_id" + lock), scope).scalar_one()
        conn.execute(text("SELECT id FROM projections WHERE id = :projection_id"), scope).scalar_one()
        existing = set(conn.execute(text("""
            SELECT id FROM conflicts
            WHERE scenario_id = :scenario_id AND projection_id = :projection_id
        """), scope).scalars())
        counts = {}
        for key, evidence in reported_evidence_by_key(conn, {**scope, "valid_at": horizon, "known_at": horizon}):
            pairs = [
                {**scope, **pair, "fact_key": key} for pair in trip_time_candidates(evidence, projection)
                if pair["id"] not in existing and evidence.conflict_opened(pair)
            ]
            if pairs:
                counts[key] = len(pairs)
                if apply:
                    persist_conflict_pairs(conn, pairs)
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True)
    parser.add_argument("--projection", required=True)
    parser.add_argument("--apply", action="store_true", help="Persist disagreements. Defaults to preview.")
    args = parser.parse_args()
    from .app.main import database

    counts = backfill(database(), args.scenario, args.projection, apply=args.apply)
    print(json.dumps({"applied": args.apply, "new_pairs": counts}, indent=2))


if __name__ == "__main__":
    main()
