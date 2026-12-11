"""Render draft incident reports from an S1 replay snapshot."""

from datetime import datetime
from io import BytesIO
from textwrap import wrap
from zoneinfo import ZoneInfo

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

_EXERCISE_ZONE = ZoneInfo("Europe/Brussels")


def _time(value: datetime | str) -> str:
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value.astimezone(_EXERCISE_ZONE).strftime("%d %b %Y, %H:%M %Z")


def _source_lines(evidence: dict, sources: dict) -> list[str]:
    source = sources.get(evidence["record_id"])
    if source is None:
        return []
    channel, reporter = source
    return [f"Source: {channel} | Reporter: {reporter}" if reporter else f"Source: {channel}"]


def _incident_lines(incident: dict, sources: dict) -> list[str]:
    lines = [incident["title"]]
    if closure := incident["closure"]:
        lines.extend([f"Closure recorded at {_time(incident['closed_at'])}", *_source_lines(closure["evidence"], sources)])
    else:
        lines.append("No closure recorded by this replay time.")
    if markers := incident["phase_markers"]:
        marker = markers[-1]
        lines.extend([f"{_time(marker['at'])} - {marker['text']}", *_source_lines(marker["source"], sources)])
    latest = max([incident["trigger"], *incident["reports"]], key=lambda report: report["available_at"])
    lines.extend([f"Latest report available at {_time(latest['available_at'])}",
                  f'"{latest["evidence"]["quote"]}"', *_source_lines(latest["evidence"], sources)])
    return lines


def _briefing_lines(snapshot: dict, valid_at: datetime, known_at: datetime) -> list[str]:
    lines = [
        f"Prepared for {snapshot['cci_lead']} | CCI lead (Infrastructure)",
        f"Winter storm exercise ({snapshot['scenario_id']})",
        f"Replay time: {_time(valid_at)}",
        f"Knowledge cutoff: {_time(known_at)}",
        f"Projection: {snapshot['projection_id']}",
        "",
        "Grid incidents",
    ]
    incidents = snapshot["incidents"]
    if not incidents:
        lines.append("No grid incidents were available at this replay time.")
    for incident in incidents:
        lines.extend([*_incident_lines(incident, snapshot["report_sources"]), ""])

    lines.extend(["", "Actions for follow-up", *_pending_action_lines(snapshot)])
    lines.append("Draft based on available replay evidence. Verify details with the source records.")
    return lines


def _pending_action_lines(snapshot: dict) -> list[str]:
    lines = []
    incidents = snapshot["incidents"]
    actions = [(incident["title"], action) for incident in incidents for action in incident["actions"]]
    actions.extend(("Crisis-wide", action) for action in snapshot["crisis_actions"])
    actions.extend(("Scope unconfirmed", action) for action in snapshot["unassigned_actions"])
    pending = [(scope, action) for scope, action in actions if action["reported_status"] != "completed"]
    if not pending:
        lines.append("No follow-up actions were available in the imported workbook at this replay time.")
    for scope, action in pending:
        status = (action["reported_status"] or "status unconfirmed").replace("_", " ")
        owner = action["owner"] or "owner unconfirmed"
        lines.extend([f"{scope} | {action['title']}", f"{status.capitalize()} | {owner}", ""])
    return lines


def render_sitrep(snapshot: dict, valid_at: datetime, known_at: datetime) -> bytes:
    return _render_report("Situation Report (SITREP) - draft", _briefing_lines(snapshot, valid_at, known_at))


def render_shift_handover(snapshot: dict, valid_at: datetime, known_at: datetime) -> bytes:
    lines = [
        f"Winter storm exercise ({snapshot['scenario_id']}) | Incoming shift",
        f"Replay time: {_time(valid_at)}",
        f"Knowledge cutoff: {_time(known_at)}",
        f"Projection: {snapshot['projection_id']}",
        "",
        "Open incidents",
    ]
    open_incidents = [incident for incident in snapshot["incidents"] if not incident["closure"]]
    if not open_incidents:
        lines.append("No open grid incidents at this replay time.")
    for incident in open_incidents:
        lines.extend([*_incident_lines(incident, snapshot["report_sources"]), ""])

    lines.extend(["", "Actions to carry over", *_pending_action_lines(snapshot), "", "Recorded closures"])
    closed_incidents = [incident for incident in snapshot["incidents"] if incident["closure"]]
    if not closed_incidents:
        lines.append("No grid incident closures recorded at this replay time.")
    for incident in closed_incidents:
        lines.extend([f"{incident['title']} | {_time(incident['closed_at'])}",
                      *_source_lines(incident["closure"]["evidence"], snapshot["report_sources"]), ""])

    lines.extend(["", "Draft based on available replay evidence. Verify details with the source records."])
    return _render_report("Shift handover report - draft", lines)


def _render_report(title: str, paragraphs: list[str]) -> bytes:
    writer = PdfWriter()
    writer.add_metadata({"/Title": title})
    # Courier's fixed advance makes wrapping predictable with PDF's built-in fonts.
    lines = [line for text in paragraphs for line in (wrap(text, 82) or [""])]
    fonts = DictionaryObject({
        NameObject(resource): DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject(family),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        })
        for resource, family in {"/Heading": "/Helvetica-Bold", "/Body": "/Courier"}.items()
    })
    heading = title.encode("cp1252").hex()
    for first in range(0, len(lines), 48):
        page = writer.add_blank_page(width=595, height=842)
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): fonts})
        commands = [f"BT /Heading 18 Tf 42 790 Td <{heading}> Tj ET",
                    "BT /Body 10 Tf 14 TL 42 757 Td"]
        for line in lines[first:first + 48]:
            # A hex string preserves parentheses and backslashes as literal PDF text.
            encoded = line.encode("cp1252", errors="replace").hex()
            commands.append(f"<{encoded}> Tj T*")
        commands.extend(["ET", f"BT /Body 9 Tf 42 42 Td (Page {first // 48 + 1}) Tj ET"])
        stream = DecodedStreamObject()
        stream.set_data("\n".join(commands).encode("ascii"))
        page.replace_contents(stream)

    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()
