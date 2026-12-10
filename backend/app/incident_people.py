"""Replay roster contacts and cited personnel changes for each incident."""

from collections import defaultdict
from datetime import datetime

from .claims import iso
from .import_interpretation import RELAY
from .people_evidence import grid_targets


def _matching_incidents(incidents, assets, sites, references, at):
    return {
        case.id for case in incidents
        if case.trigger.available_at <= at
        and (case.closure is None or case.closure.available_at >= at)
        and (case.subjects.intersection(assets) or any(
            asset.startswith("station:") and references.attributes.get(asset, {}).get("site_id") in sites
            for asset in case.subjects
        ))
    }


def people_at(rows, incidents, references, scenario_id: str, valid_at: datetime) -> dict[str, list[dict]]:
    people = defaultdict(dict)
    linked_reports = defaultdict(set)

    def remember(case_id, person_id, at, source):
        contact = references.attributes.get(person_id)
        if not contact or not person_id.startswith("contact:"):
            return None
        roster = {**contact, **contact.get("rosters", {}).get(scenario_id, {})}
        person = people[case_id].setdefault(person_id, {
            "id": person_id, "name": roster.get("name"), "role": roster.get("role"),
            "team": roster.get("crisis_cell"), "organisation": roster.get("organisation"),
            "first_seen_at": iso(at), "first_seen_source": source,
            "on_site": None, "assignments": [], "presence_history": [],
        })
        if at < datetime.fromisoformat(person["first_seen_at"]):
            person.update(first_seen_at=iso(at), first_seen_source=source)
        return person

    for case in incidents:
        for report in case.reports:
            evidence = report.evidence
            if evidence.record_id:
                linked_reports[evidence.record_id].add(case.id)
            remember(case.id, report.actor, report.available_at, {
                "record_id": evidence.record_id, "path": evidence.path, "locator": evidence.locator, "quote": evidence.quote,
            })

    seen_sources = set()
    seen_events = set()
    for row in rows:
        result = row["interpretation"] or {}
        meta = row["metadata"]
        if (row["channel"] == "eecomm" or meta.get("draft") or meta.get("snapshot")
                or meta.get("row_hidden") or meta.get("time_uncertainty")
                or RELAY.search(row["body"])
                or result.get("origin", {}).get("type") in {"copy_of", "snapshot_entry", "repeats"}
                or result.get("grouping", {}).get("reason") == "non_original_report"):
            continue
        record_id = row["record_id"]
        linked = linked_reports.get(record_id, set())
        recorded_at = row["source_time"]
        if record_id not in seen_sources and recorded_at is not None and recorded_at <= valid_at:
            seen_sources.add(record_id)
            author = references.source_author(scenario_id, meta)
            if author["status"] == "resolved":
                targets = linked
                if not targets:
                    assets, sites = grid_targets(references, row["body"])
                    matches = _matching_incidents(incidents, assets, sites, references, recorded_at)
                    targets = matches if len(matches) == 1 else set()
                for case_id in targets:
                    remember(case_id, author["candidate_ids"][0], recorded_at, {
                        "record_id": record_id, "path": row["path"], "locator": row["locator"],
                        "quote": row["body"],
                    })

        if not (event := result.get("personnel_event")):
            continue
        at = datetime.fromisoformat(result["event_at"])
        available_at = datetime.fromisoformat(result["source_available_at"])
        if max(at, available_at) > valid_at:
            continue
        matches = _matching_incidents(incidents, set(event["asset_ids"]), set(event["site_ids"]),
                                      references, available_at)
        if linked:
            matches &= linked
        if len(matches) != 1:
            continue
        case_id, = matches
        person_id = event["person_id"]
        citation = result["value_citation"]
        source = {"record_id": record_id, "path": row["path"], "locator": citation["locator"], "quote": citation["quote"]}
        person = remember(case_id, person_id, available_at, source)
        if person is None:
            continue
        observation = {"at": iso(at), "available_at": iso(available_at), "location": result["subject"], "source": source}
        for field, label, value in (("assignments", "text", event["assignment"]),
                                    ("presence_history", "on_site", event["on_site"])):
            key = (case_id, person_id, record_id, citation["start"], citation["end"], field, value)
            if value is not None and key not in seen_events:
                seen_events.add(key)
                person[field].append({**observation, label: value})

    output = {}
    for case_id, entries in people.items():
        ordered = sorted(entries.values(), key=lambda person: (person["first_seen_at"], person["id"]))
        for person in ordered:
            for history in (person["assignments"], person["presence_history"]):
                history.sort(key=lambda event: (event["at"], event["available_at"], event["source"]["record_id"]))
            if person["presence_history"]:
                person["on_site"] = person["presence_history"][-1]["on_site"]
        output[case_id] = ordered
    return output
