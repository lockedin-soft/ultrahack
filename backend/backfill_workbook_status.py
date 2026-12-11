"""Append accepted workbook grid status evidence to an existing replay."""

import argparse
from collections import defaultdict
from datetime import UTC, datetime
import json

from sqlalchemy import text
from sqlalchemy.engine import Engine

from .app.claims import _config, iso, submit_claim
from .app.incident_read import _INTERPRETATIONS
from .app.incident_sources import IncidentSources
from .app.import_interpretation import References

_EXISTING = text("""
    SELECT resolved_subject_id, property_name, observed_at, source_available_at, value_json, retracted_at
    FROM claims
    WHERE projection_id = :projection_id AND scenario_id = :scenario_id
      AND property_name IN ('operating_status', 'isolation_status')
""")


def backfill(engine: Engine, scenario: str, projection: str, assets: set[str], *, apply: bool = False) -> list[dict]:
    scope = {"scenario_id": scenario, "projection_id": projection}
    with engine.begin() as conn:
        version = conn.execute(text("SELECT config_version FROM projections WHERE id = :projection_id"),
                               scope).scalar_one()
        config = _config(conn, version)
        if "operating_status" not in config["properties"]:
            raise ValueError("This projection has no operating_status property")
        if apply:
            conn.execute(text("SELECT id FROM scenarios WHERE id = :scenario_id FOR NO KEY UPDATE"), scope).scalar_one()
        existing = defaultdict(list)
        for asset, prop, at, available_at, value, retracted_at in conn.execute(_EXISTING, scope):
            existing[(asset, prop, at)].append((available_at, json.loads(value), retracted_at))
        sources = IncidentSources(scenario, References(conn, version, [scenario]), {})
        clocks = {"valid_at": datetime.max.replace(tzinfo=UTC), "known_at": datetime.now(UTC)}
        rows = conn.execute(_INTERPRETATIONS, {**scope, **clocks}).mappings().all()
        pending = {}
        for row in rows:
            if row["channel"] != "logging":
                continue
            states = [("operating_status", status, value) for status, value in sources.workbook_operating_states(row)]
            if "isolation_status" in config["properties"] and (earthing := sources.workbook_earthing(row)):
                states.append(("isolation_status", earthing, "earthed_at_both_ends"))
            for prop, status, value in states:
                key = (status.asset_id, prop, status.at)
                if status.asset_id not in assets:
                    continue
                # A later report of the same event cannot fill the earlier replay minute.
                # Preserve precedents that are already visible, disputed or explicitly withdrawn.
                if any(available_at is None or available_at <= status.at or earlier != value or retracted_at
                       for available_at, earlier, retracted_at in existing[key]):
                    continue
                if key in pending:
                    if pending[key]["value"] != value:
                        raise ValueError(f"Different workbook statuses for {status.asset_id} at {iso(status.at)}")
                    continue
                entry = sources.workbook_entry(row)
                segment = next(item for item in row["metadata"]["segments"]
                               if (item["start"], item["end"]) == (status.start, status.end))
                citation = {
                    "path": row["path"], "sha256": row["sha256"], "record_id": row["record_id"],
                    "locator": segment["locator"], "start": status.start, "end": status.end,
                    "quote": row["body"][status.start:status.end],
                }
                pending[key] = {
                    **scope, "config_version": version, "subject_ref": status.asset_id,
                    "property": prop, "value": value,
                    "observed_at": iso(status.at), "source_id": f"workbook:{entry.cell}",
                    "provenance": {
                        "citation": citation, "attribution": {"reported": entry.cell},
                        "file": row["path"], "source_available_at": iso(status.at),
                        "extraction_rule": ("confirmed-workbook-operating-state-v1" if prop == "operating_status"
                                            else "confirmed-workbook-isolation-v1"),
                    },
                }
        details = []
        for (_, _, at), payload in sorted(pending.items(), key=lambda item: (item[0][2], item[0][0], item[0][1])):
            item = {"asset": payload["subject_ref"], "property": payload["property"],
                    "at": payload["observed_at"], "value": payload["value"],
                    "evidence": payload["provenance"]["citation"]}
            if apply:
                saved = submit_claim(engine, payload, connection=conn, config=config, source_available_at=at)
                if not saved["fact_key"]:
                    raise ValueError(f"Unable to resolve {payload['subject_ref']} to a fact")
                item["claim_id"] = saved["claim"]["id"]
            details.append(item)
        return details


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True)
    parser.add_argument("--projection", required=True)
    parser.add_argument("--asset", action="append", required=True, help="Asset ID to repair. Repeat for multiple assets.")
    parser.add_argument("--apply", action="store_true", help="Write the reviewed evidence. Defaults to preview.")
    args = parser.parse_args()
    from .app.main import database
    results = backfill(database(), args.scenario, args.projection, set(args.asset), apply=args.apply)
    print(json.dumps({"applied": args.apply, "claims": results}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
