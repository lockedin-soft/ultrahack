"""Read only source-backed communications to the press for a replay."""

import re
from datetime import datetime
from email.utils import getaddresses
from pathlib import PurePosixPath

from sqlalchemy import Connection, text


_LANGUAGE = re.compile(r"\blanguage\s*:\s*(en|nl|fr|de)\b", re.I)
_RELEASE = re.compile(r"^(?:press release|persbericht|communiqué de presse)\s*$", re.I)
_DRAFT = re.compile(r"^draft\b|\bnot for distribution\b", re.I)
_PUBLISHED = re.compile(r"(?:^|[_-])published(?:[_-]|$)", re.I)
_EXERCISE_SENDER = re.compile(r"\s*\(synthetic\)\s*$", re.I)
_STATEMENT = re.compile(r"^\s*(?:statement|verklaring|déclaration)\b[^\n]*?\((en|nl|fr|de)\)\s*:", re.I)
_SPOKESPERSON = re.compile(r"\b(?:spokesperson|woordvoerder|porte-parole)\b", re.I)
_JOURNALIST = re.compile(r"\b(?:journalist|journaliste)\b", re.I)
_ANSWER = re.compile(r"\b(?:answer|antwoord|réponse)\s*:\s*(?P<answer>\S.*?)\s*$", re.I)

PRESS_GUIDANCE = (
    "\nWhen press_candidate is present, emit one communication for its indicated line. Use source_report and asserted "
    "for a sent item. Use proposed_communication and planned for a draft. Leave time_text, qualifier and value null. "
    "The source envelope supplies its title, status and time. Editorial coverage and unanswered inquiries are press evidence only."
)

_PRESS_UPDATES = text("""
    WITH latest AS (
        SELECT DISTINCT ON (e.record_id) e.id, r.id AS record_id, r.source_time
        FROM import_extractions e
        JOIN import_runs u ON u.id = e.run_id
        JOIN import_records r ON r.id = e.record_id
        WHERE u.projection_id = :projection_id AND r.scenario_id = :scenario_id
          AND r.source_time <= :valid_at AND e.imported_at <= :known_at
          AND r.channel IN ('press', 'email', 'calls')
          AND e.status IN ('accepted', 'rejected_candidates')
        ORDER BY e.record_id, e.imported_at DESC, e.id DESC
    ), items AS (
        SELECT DISTINCT ON (l.record_id) l.record_id, l.source_time, c.interpretation->'press_update' AS item
        FROM latest l JOIN import_candidates c ON c.extraction_id = l.id
        WHERE c.rejection IS NULL AND c.interpretation ? 'press_update'
          AND c.interpretation->'origin'->>'type' IS DISTINCT FROM 'copy_of'
        ORDER BY l.record_id, c.ordinal
    )
    SELECT item FROM items ORDER BY source_time DESC, record_id DESC
""")


def press_source(record, config: dict) -> dict | None:
    options = config["things"].get("crisis", {}).get("press_updates")
    if not options or record.source_time is None or record.metadata.get("time_uncertainty") or record.metadata.get("snapshot"):
        return None
    lines = record.body.split("\n")
    attribution = record.metadata.get("attribution", {})
    if record.channel == "press" and record.metadata.get("source_kind") == "document":
        draft = bool(record.metadata.get("draft")) or any(_DRAFT.search(line) for line in lines[:3])
        published = _PUBLISHED.search(PurePosixPath(record.path).stem) and any(
            _RELEASE.fullmatch(line.strip()) for line in lines[:3]
        )
        if not draft and not published:
            return None
        for index, line in enumerate(lines[:8]):
            if (language := _LANGUAGE.fullmatch(line.strip())) and index + 1 < len(lines) and lines[index + 1].strip():
                sender = _EXERCISE_SENDER.sub("", lines[index - 1].split(" — ", 1)[0].strip()) if index else ""
                return {"kind": "release", "status": "draft" if draft else "sent", "lang": language[1].lower(),
                        "line": index + 2, "title": lines[index + 1].strip(), "to": "All media", "by": sender}
    if record.channel == "email" and not record.metadata.get("draft"):
        recipients = getaddresses([attribution.get("recipient") or ""])
        domains = options.get("recipient_domains", ())
        recipient = next((address.rsplit("@", 1)[1] for _, address in recipients
                          if "@" in address and address.rsplit("@", 1)[1].casefold() in domains), None)
        title = re.sub(r"^\[EXERCISE\]\s*", "", record.metadata.get("subject") or "", flags=re.I).strip()
        if recipient and title and (language := _STATEMENT.match(record.body)):
            return {"kind": "statement", "status": "sent", "lang": language[1].lower(), "line": 1,
                    "title": title, "to": recipient.split(".", 1)[0].title(), "by": attribution.get("sender") or ""}
    if record.channel == "calls" and not record.metadata.get("draft"):
        caller, recipient = attribution.get("caller") or "", attribution.get("recipient") or ""
        if not (_JOURNALIST.search(caller) and _SPOKESPERSON.search(recipient)):
            return None
        for index, line in enumerate(lines, 1):
            if answer := _ANSWER.search(line):
                language = re.search(r"\b(en|nl|fr|de)\b", recipient, re.I)
                return {"kind": "answer", "status": "sent", "lang": language[1].lower() if language else None,
                        "line": index, "title": answer["answer"], "to": caller.split(" (", 1)[0],
                        "by": recipient.split(" (", 1)[0]}
    return None


def press_update(record, config: dict, candidate: dict, citation: dict, at: str | None) -> dict | None:
    item = press_source(record, config)
    if item is None or at is None or candidate.get("kind") != "communication" or candidate.get("line") != item["line"]:
        return None
    if item["status"] == "draft":
        if (candidate.get("name"), candidate.get("modality")) != ("proposed_communication", "planned"):
            return None
    elif candidate.get("name") != "source_report" or candidate.get("modality") not in {"observed", "asserted", "action_taken"}:
        return None
    return {"id": record.id, "at": at, **{key: value for key, value in item.items() if key != "line"},
            "source": {"record_id": record.id, "path": record.path, "locator": citation["locator"]}}


def read_press_updates(conn: Connection, scenario_id: str, projection_id: str,
                       valid_at: datetime, known_at: datetime) -> list[dict]:
    return list(conn.execute(_PRESS_UPDATES, {"scenario_id": scenario_id, "projection_id": projection_id,
                                            "valid_at": valid_at, "known_at": known_at}).scalars())
