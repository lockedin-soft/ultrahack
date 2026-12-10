"""Read the incident sheets in the original S1 logging workbook."""

import re
from collections import defaultdict
from datetime import UTC, date, datetime, time
from functools import lru_cache

from ..grid_dataset import read_grid_references
from ..import_dataset import DEFAULT_ROOT, LOCAL_ZONE, SCENARIOS
from .import_office import read_workbook
from .import_sources import Record


SCENARIO_ID = "SYN-2027-S1"
# The S1 README supplies the exercise date for rows with only a local clock.
_EXERCISE_DATE = date(2027, 1, 19)
_WORKBOOK = f"{SCENARIOS[SCENARIO_ID]}/logging/Crisis_Logging_{SCENARIO_ID}.xlsx"
_NON_INCIDENT_LOGS = {"CCP - System Overview", "Bemanning posten", "SOC Security", "NCCN liaison"}
_CIRCUIT = re.compile(r"\b(\d{3})[.-](\d{3,4})(?:[-/](\d{3,4}))?\b")


def _cells(record: Record) -> dict[str, str]:
    return {
        segment["locator"].rsplit("!", 1)[-1].rstrip("0123456789"): record.body[segment["start"]:segment["end"]]
        for segment in record.metadata.get("segments", ())
    }


def _instant(record: Record) -> str | None:
    if record.source_time is not None:
        return record.source_time.astimezone(UTC).isoformat()
    clock = record.source_time_text
    if not clock:
        return None
    try:
        local_time = time.fromisoformat(clock.replace("h", ":").replace("u", ":"))
    except ValueError:
        return None
    return datetime.combine(_EXERCISE_DATE, local_time, LOCAL_ZONE).astimezone(UTC).isoformat()


def _station_matches(text: str, aliases: dict[str, list[dict]]) -> list[dict]:
    return [
        records[0] for alias, records in aliases.items()
        if len(records) == 1 and re.search(rf"(?<![\w-]){re.escape(alias)}(?![\w-])", text, re.IGNORECASE)
    ]


def _assets(title: str, rows: list[dict], circuits: dict[str, list[dict]], stations: dict[str, list[dict]]) -> list[dict]:
    assets = {}
    for voltage, first, second in _CIRCUIT.findall(title):
        for number in filter(None, (first, second)):
            matches = circuits.get(f"{voltage}.{number}", ())
            if len(matches) == 1:
                assets[matches[0]["id"]] = matches[0]
    if not assets:
        for station in _station_matches(title, stations):
            assets[station["id"]] = station

    # An explicitly de-energized or energized station can be affected by a circuit
    # incident. A station name used only as a circuit endpoint is not such a report.
    for row in rows:
        for cell in (row.get("D", ""), row.get("E", "")):
            station_state = re.search(r"^([^,]+?)\s+(?:spanningsloos|onder spanning)\b", cell, re.IGNORECASE)
            if station_state:
                for station in _station_matches(station_state[1], stations):
                    assets[station["id"]] = station
    return list(assets.values())


@lru_cache(maxsize=1)
def read_s1_incidents() -> dict:
    path = DEFAULT_ROOT / _WORKBOOK
    records = read_workbook(path, path.read_bytes(), LOCAL_ZONE)
    circuits: dict[str, list[dict]] = defaultdict(list)
    stations: dict[str, list[dict]] = defaultdict(list)
    for asset in read_grid_references(DEFAULT_ROOT):
        if asset["type"] == "circuit":
            circuits[asset["circuit_id"]].append(asset)
        else:
            for alias in set((asset["station"], asset["display_name"])):
                stations[alias].append(asset)

    sheets: dict[str, list[Record]] = defaultdict(list)
    for record in records:
        sheets[record.conversation].append(record)

    incidents = []
    for title, sheet in sheets.items():
        if title in _NON_INCIDENT_LOGS or _cells(sheet[0]).get("D") != "Description of the actual state":
            continue
        updates = []
        source_rows = []
        closed_at = None
        for record in sheet[1:]:
            cells = _cells(record)
            if record.metadata.get("row_hidden") or not cells.get("D"):
                continue
            at = _instant(record)
            if not at:
                continue
            source_rows.append(cells)
            updates.append({
                "at": at,
                "text": cells["D"],
                "status": cells.get("C"),
                "source": {"path": _WORKBOOK, "locator": record.locator},
            })
            if cells.get("C", "").casefold() == "closed" and cells.get("E", "").casefold() == "tab groen":
                closed_at = at
        if not updates:
            continue
        updates.sort(key=lambda update: update["at"])
        assets = _assets(title, source_rows, circuits, stations)
        main_asset = assets[0] if assets else None
        kind = {"circuit": "line", "station": "substation"}[main_asset["type"]] if main_asset else "system"
        location = ""
        if kind == "line":
            location = f"{main_asset['from_name']} – {main_asset['to_name']}"
        elif kind == "substation":
            location = main_asset["municipality"]
        cells_in_charge = {row.get("B", "").casefold() for row in source_rows}
        region = "National"
        if title.startswith("SUD "):
            region = "South"
        elif "ccno" in cells_in_charge:
            region = "North"
        incidents.append({
            "id": re.sub(r"[^a-z0-9]+", "-", title.casefold()).strip("-"),
            "title": title,
            "number": len(incidents) + 1,
            "kind": kind,
            "region": region,
            "location": location,
            "asset_ids": [asset["id"] for asset in assets],
            "phases": updates,
            "solved_at": closed_at,
        })
    return {"scenario_id": SCENARIO_ID, "incidents": incidents}
