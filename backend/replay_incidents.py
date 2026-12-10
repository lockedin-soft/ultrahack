"""Replay source-backed report interpretations against the original exercise corpus."""

import argparse
from collections import defaultdict
import csv
from dataclasses import asdict
from datetime import UTC, date, datetime, time
from hashlib import sha256
import json
import re
from pathlib import Path

from .app.incident_flow import Evidence, Report, replay
from .grid_dataset import _CIRCUITS, _STATIONS, _grid_records
from .import_dataset import DEFAULT_ROOT, LOCAL_ZONE, SCENARIOS, parse_dataset_source, sources


def _read_sources(root: Path, scenario: str):
    records = {}
    for source in sources(root, scenario, include_shared=True):
        if source.disposition is not None:
            continue
        raw = source.path.read_bytes()
        digest = sha256(raw).hexdigest()
        path = source.path.relative_to(root).as_posix()
        for record in parse_dataset_source(root, source.path, source.channel, raw):
            records[path, record.locator] = (record, digest)
    return records


def _available(record, day: date) -> datetime:
    if record.source_time is not None and not record.metadata.get("time_uncertainty"):
        return record.source_time
    # The exercise date is explicit in the scenario, while some workbook rows
    # carry only a local clock. A missing or ambiguous clock cannot open a case.
    if record.metadata.get("source_kind") != "workbook" or not record.source_time_text:
        raise ValueError("The cited record has no usable report time")
    clock = time.fromisoformat(record.source_time_text.replace("h", ":").replace("u", ":"))
    return datetime.combine(day, clock, LOCAL_ZONE).astimezone(UTC)


def _actors(root: Path, scenario: str) -> dict[str, set[tuple[str, str]]]:
    roster = root / SCENARIOS[scenario] / "roster_crisis_contacts.csv"
    with roster.open(encoding="utf-8-sig", newline="") as file:
        contacts: dict[str, set[tuple[str, str]]] = {}
        for contact in csv.DictReader(file):
            for alias in (contact["name"], contact["email"]):
                contacts.setdefault(alias.casefold(), set()).add((contact["email"], contact["role"]))
    return contacts


def _authority(record, contacts: dict[str, set[tuple[str, str]]]) -> str:
    attribution = record.metadata.get("attribution", {})
    author = attribution.get("sender_email") or attribution.get("sender") or attribution.get("speaker")
    roles = contacts.get(author.casefold(), set()) if author else set()
    if len(roles) == 1:
        return next(iter(roles))[1]
    if record.metadata.get("source_kind") == "workbook" and record.metadata.get("sheet_state") == "visible":
        # Column B is the authoring crisis cell in the structured control-room log.
        for segment in record.metadata.get("segments", ()):
            if segment["locator"].rsplit("!", 1)[-1].rstrip("0123456789") == "B":
                return f"workbook:{record.body[segment['start']:segment['end']]}"
    return ""


def _references(root: Path) -> dict[str, set[str]]:
    references: dict[str, set[str]] = {}
    for reference in _grid_records({path: (root / path).read_bytes() for path in (_STATIONS, _CIRCUITS)}):
        for alias in reference["aliases"]:
            references.setdefault(alias.casefold(), set()).add(reference["id"])
    return references


def _subjects(names: list[str], support: str, references: dict[str, set[str]]) -> tuple[str, ...]:
    subjects = []
    for name in names:
        alias = name.removeprefix("system:")
        if not alias or not re.search(rf"(?<![\w-]){re.escape(alias)}(?![\w-])", support, re.I):
            raise ValueError(f"Affected subject is absent from the source: {name}")
        if name.startswith("system:"):
            subjects.append("system:" + re.sub(r"[^a-z0-9]+", "-", alias.casefold()).strip("-"))
        else:
            matches = references.get(alias.casefold(), set())
            if len(matches) != 1:
                raise ValueError(f"Affected grid subject needs a unique reference: {name}")
            subjects.append(next(iter(matches)))
    return tuple(subjects)


def _saved_status_reports(records, contacts, snapshot: dict, scenario: str, reviewed: set) -> tuple[list[Report], dict]:
    if snapshot["scope"]["scenario_id"] != scenario:
        raise ValueError("Saved facts are for a different scenario")
    by_locator = defaultdict(list)
    for (path, locator), (record, _) in records.items():
        by_locator[locator].append((path, record))

    reports, counts = [], {"provided": 0, "source_verified": 0, "status_updates_used": 0}
    for detail in snapshot["reports"]:
        for claim in detail["evidence"]:
            counts["provided"] += 1
            cite = claim["provenance"]["citation"]
            quote = cite["quote"]
            matches = [(path, record) for path, record in by_locator[cite["locator"]]
                       if quote and quote in record.body]
            if len(matches) != 1:
                continue
            path, record = matches[0]
            counts["source_verified"] += 1
            if ((path, record.locator) in reviewed or claim["property"] != "operating_status"
                    or claim.get("retracted_at") or record.source_time is None
                    or any(record.metadata.get(flag) for flag in ("draft", "snapshot", "parse_error", "row_hidden"))):
                continue
            reports.append(Report(
                id=claim["id"], available_at=record.source_time, actor=_authority(record, contacts),
                action="update", kind=claim["property"], subjects=(claim["subject_id"],),
                evidence=Evidence(path, cite["locator"], quote, cite["record_id"]),
                occurred_at=datetime.fromisoformat(claim["observed_at"]),
            ))
            counts["status_updates_used"] += 1
    return reports, counts


def replay_source_reports(root: Path, scenario: str, annotations: dict, saved_facts: dict | None = None) -> dict:
    records = _read_sources(root, scenario)
    contacts = _actors(root, scenario)
    references = _references(root)
    day = date.fromisoformat(annotations["exercise_date"])
    reports = []
    evidence_ids = {}
    earlier_source = {}
    selected_sources = set()
    for item in annotations["reports"]:
        path = f"{SCENARIOS[scenario]}/{item['file']}"
        locator = item["locator"]
        record, digest = records[path, locator]
        quote = item["quote"]
        if not quote or record.body.count(quote) != 1:
            raise ValueError(f"Quote must occur once in {path} {locator}")
        if any(record.metadata.get(flag) for flag in ("draft", "snapshot", "parse_error", "row_hidden")):
            raise ValueError(f"Evidence-only source cannot drive incidents: {path} {locator}")
        report_id = sha256(f"{path}\0{digest}\0{locator}\0{quote}".encode()).hexdigest()
        follows = evidence_ids.get(item.get("follows"))
        if item.get("follows") and not follows:
            raise ValueError(f"Continuation must cite a preceding report: {locator}")
        if item["key"] in evidence_ids:
            raise ValueError(f"Duplicate report key: {item['key']}")
        evidence_ids[item["key"]] = report_id
        selected_sources.add((path, locator))
        support = quote + "\n" + record.metadata.get("sheet", "")
        earlier_source[item["key"]] = support
        if follows:
            support += "\n" + earlier_source[item["follows"]]
        action = item["action"]
        if action not in {"impact", "update", "close", "observe", "unclear"}:
            raise ValueError(f"Unknown report action: {action}")
        reports.append(Report(
            id=report_id, available_at=_available(record, day), actor=_authority(record, contacts),
            action=action, kind=item["kind"], subjects=_subjects(item["subjects"], support, references),
            evidence=Evidence(path, locator, quote, report_id), follows=follows,
            related_subjects=_subjects(item.get("related_subjects", []), quote, references),
        ))

    saved_counts = None
    if saved_facts is not None:
        saved_reports, saved_counts = _saved_status_reports(records, contacts, saved_facts, scenario, selected_sources)
        reports.extend(saved_reports)
    incidents, decisions = replay(scenario, reports, frozenset(annotations["authorized_roles"]))
    return {
        "scenario_id": scenario,
        "source_records_read": len(records),
        "source_records_reviewed": len(selected_sources),
        "saved_fact_evidence": saved_counts,
        "incidents": [asdict(incident) for incident in incidents],
        "decisions": [asdict(decision) for decision in decisions],
    }


def _json_value(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, set):
        return sorted(value)
    raise TypeError(type(value).__name__)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True, choices=SCENARIOS)
    parser.add_argument("--interpretations", required=True, type=Path)
    parser.add_argument("--saved-facts", type=Path, help="Optional saved scenario fact histories")
    parser.add_argument("--dataset-root", type=Path, default=DEFAULT_ROOT)
    args = parser.parse_args()
    annotations = json.loads(args.interpretations.read_bytes())
    saved_facts = json.loads(args.saved_facts.read_bytes()) if args.saved_facts else None
    print(json.dumps(replay_source_reports(args.dataset_root, args.scenario, annotations, saved_facts),
                     indent=2, ensure_ascii=False, default=_json_value))


if __name__ == "__main__":
    main()
