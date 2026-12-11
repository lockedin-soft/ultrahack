"""Read-only, replay-scoped data for the S1 analysis workspace."""

import re
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime
from functools import cached_property
from typing import Any
from zoneinfo import ZoneInfo

from fastapi.encoders import jsonable_encoder
from sqlalchemy import bindparam, text
from sqlalchemy.engine import Engine

from .claims import _projection_config, read_fact, read_facts
from .import_interpretation import References
from .incident_read import read_incidents

SCENARIO = "SYN-2027-S1"
DEFAULT_PROJECTION = "cdc6824a-649e-40da-82fa-1d512f20d54e"
KNOWN_AT = datetime.fromisoformat("2027-01-20T00:00:00+00:00")
LIMIT = 16
COUNT_SOURCE_LIMIT = 24
BRUSSELS = ZoneInfo("Europe/Brussels")

_VISIBLE_REPORT = """
    r.scenario_id = :scenario AND r.source_time <= :valid_at AND r.imported_at <= :known_at
    AND (first_run.projection_id = :projection OR EXISTS (
        SELECT 1 FROM import_extractions e JOIN import_runs u ON u.id = e.run_id
        WHERE e.record_id = r.id AND u.projection_id = :projection AND e.imported_at <= :known_at
    ))
"""

_REPORTS = text(f"""
    SELECT r.id, r.path, r.channel, r.locator, r.source_time,
           CASE WHEN :record_id <> '' THEN left(r.body, 2400)
                ELSE ts_headline('simple', left(r.body, 24000), websearch_to_tsquery('simple', :query),
                                 'StartSel="", StopSel="", MaxWords=52, MinWords=20, MaxFragments=2')
           END AS quote
    FROM import_records r
    JOIN import_runs first_run ON first_run.id = r.first_run_id
    WHERE {_VISIBLE_REPORT}
      AND ((:record_id <> '' AND r.id = :record_id) OR
           (:record_id = '' AND to_tsvector('simple', r.body) @@ websearch_to_tsquery('simple', :query)))
    ORDER BY r.source_time DESC, r.id
    LIMIT :limit
""")

_SOURCE_LOCATIONS = text(f"""
    SELECT r.id, r.path, r.locator, r.source_time
    FROM import_records r
    JOIN import_runs first_run ON first_run.id = r.first_run_id
    WHERE {_VISIBLE_REPORT} AND r.id IN :record_ids
""").bindparams(bindparam("record_ids", expanding=True))


def _replay_time(value: datetime | str | None) -> str | None:
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value.astimezone(BRUSSELS).isoformat() if value is not None else None


def _source(record: dict) -> dict | None:
    if not any(record.get(field) for field in ("path", "locator", "quote")):
        return None
    quote = record.get("quote")
    return {
        "path": record.get("path"),
        "locator": record.get("locator"),
        "quote": quote[:2400] if isinstance(quote, str) else "",
        "reported_at": _replay_time(record.get("source_time")),
    }


def _grid_source(reference: dict) -> dict | None:
    if reference.get("branch_uid"):
        return _source({"path": "grid/circuits.csv", "locator": reference.get("circuit_id")})
    if reference.get("geo_node_id"):
        return _source({"path": "grid/stations.csv", "locator": reference.get("display_name")})
    return None


class ReplayReads:
    def __init__(self, engine: Engine, projection: str):
        self.engine = engine
        self.projection = projection
        self._snapshots: dict[datetime, list[dict]] = {}

    @cached_property
    def projection_config(self) -> dict:
        with self.engine.connect() as conn:
            return _projection_config(conn, self.projection)

    @cached_property
    def references(self) -> References:
        version = self.projection_config["version"]
        with self.engine.connect() as conn:
            return References(conn, version, [SCENARIO])

    def _facts(self, at: datetime) -> list[dict]:
        if at not in self._snapshots:
            snapshot = read_facts(self.engine, SCENARIO, at, KNOWN_AT, self.projection, include_provenance=True)
            self._snapshots[at] = snapshot["facts"]
        return self._snapshots[at]

    def _label(self, subject: str) -> str:
        ref = self.references.attributes.get(subject, {})
        return ref.get("display_name") or ref.get("circuit_id") or ref.get("label") or subject

    def _report_scope(self, at: datetime) -> dict:
        return {"scenario": SCENARIO, "projection": self.projection, "valid_at": at, "known_at": KNOWN_AT}

    def _fact_sources(self, facts: Iterable[dict], at: datetime) -> list[dict | None]:
        provenances = [fact.get("provenance") or {} for fact in facts]
        citations = [item.get("citation") or {} for item in provenances]
        record_ids = {record_id for item in citations if isinstance(record_id := item.get("record_id"), str)}
        locations = {}
        if record_ids:
            with self.engine.connect() as conn:
                for row in conn.execute(_SOURCE_LOCATIONS, {**self._report_scope(at), "record_ids": sorted(record_ids)}).mappings():
                    locations[row["id"]] = dict(row)
        sources = []
        for provenance, citation in zip(provenances, citations, strict=True):
            location = locations.get(citation.get("record_id"), {})
            sources.append(_source({
                **location, **citation,
                "path": location.get("path") or provenance.get("file") or citation.get("path"),
                "locator": citation.get("locator") or location.get("locator"),
                "source_time": location.get("source_time"),
            }))
        return sources

    def _fact(self, fact: dict, at: datetime, source: dict | None) -> dict:
        subject = fact["subject_id"]
        property_name = fact["property"]
        return {
            "label": self._label(subject),
            "detail": property_name.replace("_", " "),
            "fact_key": fact.get("fact_key") or f"{subject}.{property_name}",
            "asset_ids": [subject] if subject.startswith(("station:", "circuit:")) else [],
            "value": fact["value"],
            "at": _replay_time(fact["observed_at"]),
            "as_of": at.isoformat(),
            "available_at": _replay_time(fact.get("source_available_at")),
            "claim_id": fact.get("claim_id") or fact.get("id"),
            "property": property_name,
            "unit": self.projection_config["properties"].get(property_name, {}).get("unit"),
            "scope": fact.get("scope_label") or fact.get("scope"),
            "approximate": fact.get("approximate"),
            "source": source,
        }

    def query_facts(self, at: datetime, property: str = "", subject_ids: list[str] | None = None,
                    value: Any = None, group_by_value: bool = False, asset_type: str = "") -> dict:
        if group_by_value and not property:
            raise ValueError("Choose a fact property before counting values.")
        if property == "operating_status" and isinstance(value, str):
            value = "_".join(value.casefold().replace("-", " ").split())
        ids = set(subject_ids or ())
        facts = [fact for fact in self._facts(at)
                 if (not property or fact["property"] == property)
                 and (not ids or fact["subject_id"] in ids)
                 and (not asset_type or fact["subject_id"].startswith(f"{asset_type}:"))
                 and (value is None or fact["value"] == value)]
        if group_by_value:
            groups = defaultdict(list)
            for fact, source in zip(facts, self._fact_sources(facts, at), strict=True):
                groups[fact["value"]].append(source)
            rows = []
            for group, members in sorted(groups.items(), key=lambda item: -len(item[1]))[:LIMIT]:
                sources = {(source["path"], source["locator"], source["quote"]): source
                           for source in members if source}
                rows.append({
                    "label": str(group).replace("_", " ") if group is not None else "Unknown",
                    "detail": property.replace("_", " "),
                    "value": len(members),
                    "property": f"count:{property}",
                    "unit": "facts",
                    "as_of": at.isoformat(),
                    "count_basis": {
                        "count": len(members),
                        "cited": sum(source is not None for source in members),
                        "total_sources": len(sources),
                        "sources": list(sources.values())[:COUNT_SOURCE_LIMIT],
                    },
                })
            return {"rows": rows, "matched": len(groups), "fact_count": len(facts)}
        selected = sorted(facts, key=lambda fact: fact["observed_at"], reverse=True)[:LIMIT]
        rows = [self._fact(fact, at, source) for fact, source in zip(selected, self._fact_sources(selected, at), strict=True)]
        return {"rows": rows, "matched": len(facts)}

    def inspect_fact(self, at: datetime, fact_key: str) -> dict:
        detail = read_fact(self.engine, fact_key, SCENARIO, at, KNOWN_AT, self.projection)
        current = (detail["fact"] or {}).get("claim_id")
        disputes = defaultdict(list)
        for conflict in detail["conflicts"]:
            for side in conflict["sides"]:
                disputes[side["id"]].append({"id": conflict["id"], "resolved": conflict["resolution"] is not None})
        rows = []
        reports = sorted(detail["evidence"], key=lambda report: (report["id"] == current, report["observed_at"]), reverse=True)
        selected = reports[:LIMIT]
        for report, source in zip(selected, self._fact_sources(selected, at), strict=True):
            row = self._fact(report, at, source)
            row.update(
                detail=("Current report" if report["id"] == current else "Earlier report"),
                current=report["id"] == current,
                retracted_at=_replay_time(report.get("retracted_at")),
                corrects_claim_id=report.get("corrects_claim_id"),
                conflicts=disputes[report["id"]],
            )
            rows.append(row)
        return {"rows": rows, "matched": len(reports)}

    def search_reports(self, at: datetime, query: str = "", record_id: str = "") -> dict:
        if bool(query) == bool(record_id):
            raise ValueError("Supply a report search query or an exact record ID.")
        with self.engine.connect() as conn:
            reports = conn.execute(_REPORTS, {
                **self._report_scope(at),
                "query": query, "record_id": record_id, "limit": 9,
            }).mappings().all()
        return {
            "rows": [{
                "label": report["path"].rsplit("/", 1)[-1],
                "detail": report["channel"],
                "at": _replay_time(report["source_time"]),
                "record_id": report["id"],
                "source": _source(report),
            } for report in reports[:8]],
            "truncated": len(reports) > 8,
        }

    def query_incidents(self, at: datetime, incident_id: str = "", query: str = "") -> dict:
        snapshot = read_incidents(self.engine, SCENARIO, self.projection, valid_at=at, known_at=KNOWN_AT)
        terms = set(re.findall(r"\w+", query.casefold()))
        include_history = bool(incident_id or terms)
        rows = []
        for incident in snapshot["incidents"]:
            if incident_id and incident["id"] != incident_id:
                continue
            if terms and not terms.issubset(re.findall(r"\w+", incident["title"].casefold())):
                continue
            markers = incident["phase_markers"]
            assets = [subject for subject in incident["subjects"] if subject.startswith(("station:", "circuit:"))]
            for marker in (markers if include_history else markers[-1:]):
                rows.append({
                    "label": incident["title"], "detail": marker["text"], "value": marker["state"],
                    "at": _replay_time(marker["at"]), "available_at": _replay_time(marker["available_at"]),
                    "asset_ids": assets, "incident_id": incident["id"],
                    "report_id": marker["report_id"],
                    "source": _source({**marker["source"], "source_time": marker["available_at"]}),
                })
            if include_history:
                for action in incident["actions"]:
                    rows.append({
                        "label": action["title"], "detail": action["owner"], "at": _replay_time(action["recorded_at"]),
                        "value": action["reported_status"], "incident_id": incident["id"], "action_id": action["id"],
                        "source": _source(action["sources"][-1]) if action["sources"] else None,
                    })
        rows.sort(key=lambda row: row["at"], reverse=True)
        return {"rows": jsonable_encoder(rows[:LIMIT]), "matched": len(rows)}

    def find_assets(self, at: datetime, query: str) -> dict:
        aliases = self.references.aliases
        refs = self.references.attributes
        key = query.casefold()
        matches = set(aliases.get(key, ()))
        if not matches:
            matches = {identifier for alias, ids in aliases.items() if key in alias for identifier in ids}
        if not matches:
            words = sorted(re.findall(r"\w+", key))
            for identifier, ref in refs.items():
                endpoints = [refs.get(ref.get(field), {}).get("station") for field in ("from_station_id", "to_station_id")]
                if all(endpoints) and words == sorted(re.findall(r"\w+", " ".join(endpoints).casefold())):
                    matches.add(identifier)
        assets = [identifier for identifier in sorted(matches) if identifier.startswith(("station:", "circuit:"))]
        rows = []
        for identifier in assets[:LIMIT]:
            ref = refs[identifier]
            endpoints = [ref[key] for key in ("from_station_id", "to_station_id") if ref.get(key)]
            row = {"label": self._label(identifier), "asset_ids": [identifier], "source": _grid_source(ref)}
            if endpoints:
                row.update(endpoints=endpoints, detail=" · ".join(self._label(endpoint) for endpoint in endpoints))
            rows.append(row)
        return {"rows": rows, "matched": len(assets)}

    def neighbors(self, at: datetime, station_id: str, hops: int = 1) -> dict:
        refs = self.references.attributes
        if not station_id.startswith("station:") or station_id not in refs:
            raise ValueError("Use a station ID returned by find_assets.")
        edges = defaultdict(list)
        for identifier, ref in refs.items():
            first, second = ref.get("from_station_id"), ref.get("to_station_id")
            if identifier.startswith("circuit:") and first and second:
                edges[first].append((identifier, second))
                edges[second].append((identifier, first))
        visited, frontier, circuits = {station_id}, {station_id}, {}
        for depth in range(1, hops + 1):
            next_frontier = set()
            for station in sorted(frontier):
                for circuit, neighbor in edges[station]:
                    circuits.setdefault(circuit, (station, neighbor, depth))
                    if neighbor not in visited:
                        next_frontier.add(neighbor)
            visited.update(next_frontier)
            frontier = next_frontier
        return {
            "rows": [{
                "label": self._label(circuit),
                "detail": f"{self._label(first)} · {self._label(second)}",
                "value": hops_from_seed,
                "property": "topology_hops",
                "asset_ids": [circuit, first, second],
                "seed_asset_id": station_id,
                "source": _grid_source(refs[circuit]),
            } for circuit, (first, second, hops_from_seed) in list(circuits.items())[:LIMIT]],
            "matched": len(circuits),
            "meaning": "Registered physical connections. Hop count is measured from the selected station. Operating status is separate.",
        }
