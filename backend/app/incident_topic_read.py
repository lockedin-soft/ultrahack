"""Read persisted topic membership and its source passages at replay cutoffs."""

from collections import defaultdict
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.engine import Connection, Engine

from .claims import _projection_config, _read_conflicts, iso, loads
from .conflicts import fact_evidence
from .incident_phases import display_fields
from .incident_read import incident_snapshot, incident_sources, reviewed_workbook_rows
from .incident_topic_claims import cited_claims, passage_claims
from .incident_topic_discovery import decisions_by_record, membership_rejections
from .incident_topic_projection import S1, projection_status, topic_events


def _scope(scenario_id: str, projection_id: str, valid_at: datetime, known_at: datetime) -> dict:
    if scenario_id != S1:
        raise HTTPException(404, "incident topics are unavailable for this scenario")
    return {"scenario_id": scenario_id, "projection_id": projection_id, "valid_at": valid_at, "known_at": known_at}


def _clock_fields(scope: dict) -> dict:
    return {**scope, "valid_at": iso(scope["valid_at"]), "known_at": iso(scope["known_at"])}


def _public_source(source: dict) -> dict:
    return {key: value for key, value in source.items() if key != "thread"}


def read_topic_incidents(engine: Engine, scenario_id: str, projection_id: str,
                         valid_at: datetime, known_at: datetime) -> dict:
    scope = _scope(scenario_id, projection_id, valid_at, known_at)
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        sources = incident_sources(conn, scenario_id, projection_id)
        incidents, _, _ = incident_snapshot(conn, sources, projection_id, valid_at, known_at)
    return {**_clock_fields(scope), "incidents": [{
        "id": incident.id, "reference": incident.reference,
        "title": display_fields(incident, sources.references.attributes)["title"],
        "trigger": {
            "record_id": incident.trigger.evidence.record_id,
            "path": incident.trigger.evidence.path,
            "locator": incident.trigger.evidence.locator,
        },
    } for incident in incidents]}


def read_topic_decisions(engine: Engine, scenario_id: str, projection_id: str,
                         valid_at: datetime, known_at: datetime) -> dict:
    scope = _scope(scenario_id, projection_id, valid_at, known_at)
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        sources = incident_sources(conn, scenario_id, projection_id)
        _, reports, _ = incident_snapshot(conn, sources, projection_id, valid_at, known_at)
        events = topic_events(conn, scope)
    return {**_clock_fields(scope), "decisions": [
        _audit_entry(event, item, rejection)
        for event, item, rejection in _checked_entries(events, reports)
    ]}


def _checked_entries(events, reports):
    entries = [(event, item) for event in events for item in event["decisions"]]
    rejections = membership_rejections([item for _, item in entries], decisions_by_record(reports))
    for (event, item), rejection in zip(entries, rejections, strict=True):
        yield event, item, rejection


def _audit_entry(event, item: dict, rejection: str | None) -> dict:
    result = {
        **{key: item[key] for key in ("incident_id", "topic_id", "outcome", "reason", "candidates", "claim_ids")},
        "source": _public_source(item["source"]), "association_valid_at": iso(event["valid_at"]),
        "association_known_at": iso(event["known_at"]), "clarified_by": item.get("clarified_by"),
    }
    if rejection:
        result.update(previous_incident_id=item["incident_id"], previous_topic_id=item["topic_id"],
                      incident_id=None, topic_id=None, reason=rejection, outcome="unresolved")
        if item.get("clarified_by"):
            result.update(previous_clarified_by=item["clarified_by"], clarified_by=None)
    return result


def read_incident_topics(engine: Engine, incident_id: str, scenario_id: str, projection_id: str,
                         valid_at: datetime, known_at: datetime) -> dict:
    scope = _scope(scenario_id, projection_id, valid_at, known_at)
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        sources = incident_sources(conn, scenario_id, projection_id)
        reviewed = reviewed_workbook_rows(conn, sources, projection_id, known_at)
        incidents, reports, _ = incident_snapshot(conn, sources, projection_id, valid_at, known_at, reviewed_rows=reviewed)
        if not any(incident.id == incident_id for incident in incidents):
            raise HTTPException(404, "incident not found at this replay cutoff")
        events = topic_events(conn, scope)
        coverage = projection_status(conn, scope, sources, reviewed)
        if coverage == "needs_regeneration":
            events = []
        by_topic = defaultdict(list)
        for event, item, rejection in _checked_entries(events, reports):
            if item["incident_id"] == incident_id and not rejection:
                by_topic[item["topic_id"]].append((event, item))
        record_ids = sorted({item["source"]["record_id"] for items in by_topic.values() for _, item in items})
        by_record = defaultdict(list)
        for row in cited_claims(conn, scope, record_ids):
            citation = loads(row["provenance_json"], {}).get("citation")
            if isinstance(citation, dict):
                by_record[citation.get("record_id")].append(row)
        config = _projection_config(conn, projection_id)
        topics = [_render_topic(conn, config, scope, topic_id, items, by_record)
                  for topic_id, items in by_topic.items() if items]
    return {**_clock_fields(scope), "incident_id": incident_id, "projection_ready": coverage == "ready",
            "projection_status": coverage,
            "topics": sorted(topics, key=lambda topic: (topic["title"].casefold(), topic["id"]))}


def _render_topic(conn: Connection, config: dict, scope: dict, topic_id: str, items: list,
                  by_record: dict) -> dict:
    valid_at, known_at = scope["valid_at"], scope["known_at"]
    links = {}
    for event, item in items:
        links[(item["source"]["id"], item["state_key"])] = (event, item)
    ordered = sorted(links.values(), key=lambda pair: (
        pair[1]["source"]["source_time"], pair[0]["known_at"], pair[1]["source"]["record_id"],
        pair[1]["source"]["start"],
    ))
    claims_for = {item["source"]["id"]: passage_claims(item["source"], by_record[item["source"]["record_id"]])
                  for _, item in ordered}
    linked = {row["id"]: row for claims in claims_for.values() for row in claims}
    by_fact = defaultdict(set)
    for row in linked.values():
        by_fact[row["fact_key"]].add(row["id"])
    ledgers = {key: fact_evidence(conn, {**scope, "fact_key": key}) for key in sorted(by_fact)}
    active = {claim_id for claim_id, row in linked.items() if ledgers[row["fact_key"]].active(row, valid_at, known_at)}
    conflicts = _linked_disputes(conn, config, scope, by_fact, ledgers)
    disputed = {side for conflict in conflicts if conflict["status"] == "open" for side in conflict["claim_ids"]}

    evidence = []
    latest_states = {}
    for event, item in ordered:
        source = item["source"]
        claims = claims_for[source["id"]]
        claim_ids = sorted(row["id"] for row in claims)
        eligible = set(claim_ids).intersection(active)
        evidence.append({
            **_public_source(source), "status": _status(item, claims, eligible, disputed, known_at),
            "claim_ids": claim_ids, "association_valid_at": iso(event["valid_at"]),
            "association_known_at": iso(event["known_at"]), "clarified_by": item.get("clarified_by"),
        })
        evidence_item = evidence[-1]
        state_key = item["state_key"]
        if state_key and (not claims or eligible):
            # A correction or late report does not win by import time alone.
            observed = max((row["observed_at"] for row in claims if row["id"] in eligible),
                           default=datetime.fromisoformat(source["source_time"]))
            key = observed, event["known_at"], source["id"]
            if state_key not in latest_states or key > latest_states[state_key][0]:
                latest_states[state_key] = (key, item["title"], {
                    "key": state_key, "text": source["quote"], "source_id": source["id"],
                    "claim_ids": sorted(eligible), "status": evidence_item["status"],
                })
    ranked = sorted(latest_states.values(), key=lambda entry: entry[0], reverse=True)
    summaries = [state for _, _, state in ranked]
    return {"id": topic_id, "title": ranked[0][1] if ranked else "Discussion",
            "summary": summaries, "evidence": evidence, "conflicts": conflicts,
            "status": "disputed" if disputed else summaries[0]["status"] if summaries else "unconfirmed"}


def _status(item: dict, claims: list, eligible: set[str], disputed: set[str], known_at: datetime) -> str:
    if disputed.intersection(eligible):
        return "disputed"
    if claims and not eligible:
        if all(row["retracted_at"] is not None and row["retracted_at"] <= known_at for row in claims):
            return "retracted"
        return "superseded"
    return "confirmed" if item["confirmed"] else "unconfirmed"


def _linked_disputes(conn: Connection, config: dict, scope: dict, by_fact: dict, ledgers: dict) -> list[dict]:
    conflicts = []
    for fact_key in sorted(by_fact):
        if len(ledgers[fact_key].rows) < 2:
            continue
        params = {**scope, "fact_key": fact_key}
        for conflict in _read_conflicts(conn, params, ledgers[fact_key], config):
            sides = conflict["sides"]
            ids = [side["id"] for side in sides if side["id"] in by_fact[fact_key]]
            if not ids:
                continue
            status = conflict["status"]
            if status == "open" and not all(side["active"] for side in sides):
                status = "superseded"
            # Keep the dispute visible without disclosing any unlinked side.
            conflicts.append({"id": conflict["id"], "claim_ids": ids, "status": status,
                              "resolution": conflict["resolution"] if len(ids) == len(sides) else None})
    return conflicts
