"""Deterministic readers for the supplied conversational crisis exports."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import parsedate_to_datetime
from io import StringIO
from pathlib import Path
from zoneinfo import ZoneInfo


@dataclass(frozen=True)
class Record:
    locator: str
    conversation: str
    body: str
    source_time: datetime | None
    source_time_text: str | None
    metadata: dict


# All three scenario READMEs identify the exports' local clocks as Europe/Brussels.
_BRUSSELS = ZoneInfo("Europe/Brussels")
_WHATSAPP = re.compile(r"^(?P<clock>\d{1,2}/\d{1,2}/\d{4}, \d{1,2}:\d{2}(?::\d{2})?) - (?P<text>.*)")
_JABBER = re.compile(r"^\[(?P<clock>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] (?P<text>.*)")
_TURN = re.compile(r"^\[(?P<clock>\d{2}:\d{2}:\d{2})\] (?P<text>.*)")
_PHOTO = re.compile(r"^\[photo: (?P<name>[^\r\n\]]+)\]\r?$", re.MULTILINE)
_ATTACHMENT_REFERENCES = ("Notification form attached.", "IOCs attached (hashes, IPs, domains).")
_EVENT_DAY = r"(?:yesterday|today|tomorrow|\d{4}-\d{2}-\d{2})\b"
_LEADING_EVENT_DAY = re.compile(rf"^\s*(?:on\s+)?(?P<day>{_EVENT_DAY})", re.IGNORECASE)
_COMPLETED_VERB = r"\b(?:notified|informed|called|reported|confirmed|started|completed|restored|reopened|closed|arrived)\b"
_CLAUSE_BREAK = re.compile(
    rf"(?:\s*,\s*|\s+)(?:and|but|yet|whereas)\s++(?!(?:then\s+)?{_COMPLETED_VERB})",
    re.IGNORECASE,
)
_CONDITIONAL_LEAD = re.compile(r"^\s*if\b", re.IGNORECASE)
_COMPLETED_EVENT_CLOCK = re.compile(
    _COMPLETED_VERB
    + rf"\s+(?:(?:on\s+)?(?P<before>{_EVENT_DAY})\s+)?(?:at\s+)?"
    rf"(?P<clock>(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?![\d:])"
    rf"(?:\s+(?:on\s+)?(?P<after>{_EVENT_DAY}))?",
    re.IGNORECASE,
)
_NON_ACTUAL_EVENT = re.compile(
    r"\b(?:not|never|will|would|should|could|might|may|must|to be|planned|expected|scheduled|if)\b",
    re.IGNORECASE,
)
_INLINE_REFERENCE = re.compile(
    r"\b(?P<languages>(?:NL|FR)(?:\s*/\s*(?:NL|FR))?)\s+attached in (?:the )?mail body below\b",
    re.IGNORECASE,
)
_TRANSLATION_SECTION = re.compile(
    r"^[ \t]*(?:\[(?P<bracketed>NL|FR)\]|(?P<label>NL|FR)[ \t]*[:–—-])(?=\s|$)",
    re.IGNORECASE | re.MULTILINE,
)
_MAIL_FOOTER = re.compile(r"^[ \t]*--[ \t]*\r?$", re.MULTILINE)


def _local_time(text: str | None, fmt: str) -> datetime | None:
    if text is None:
        return None
    try:
        local = datetime.strptime(text, fmt)
    except ValueError:
        return None
    first = local.replace(tzinfo=_BRUSSELS, fold=0)
    if first.utcoffset() != local.replace(tzinfo=_BRUSSELS, fold=1).utcoffset():
        # A local timestamp during a clock change does not identify a unique instant.
        return None
    return first.astimezone(timezone.utc)


def _explicit_time(text: str | None, *, rfc822: bool = False) -> tuple[datetime | None, str | None]:
    if not text:
        return None, None
    try:
        dt = parsedate_to_datetime(text) if rfc822 else datetime.fromisoformat(text)
    except (ValueError, OverflowError):
        return None, None
    if dt is None or dt.utcoffset() is None:
        return None, None
    offset = re.search(r"(Z|[+-]\d{2}:?\d{2})$", text)
    return dt.astimezone(timezone.utc), offset[0] if offset else dt.tzname()


def _timing(clock: str | None, instant: datetime | None, zone: str | None) -> dict:
    metadata = {"source_timezone": zone} if zone else {}
    if instant is None:
        metadata["time_uncertainty"] = "unresolved_source_time" if clock else "missing_source_time"
    return metadata


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _object(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def _attribution(**roles: str | None) -> dict:
    return {**roles, "status": "source_reported" if any(roles.values()) else "unknown"}


def _payload(kind: str, reference: str, evidence: str, reason: str) -> dict:
    return {"kind": kind, "reference": reference, "evidence": evidence, "reason": reason}


def _reported_day(text: str | None, authored_day: date) -> date | None:
    if text is None:
        return authored_day
    try:
        match text.casefold():
            case "yesterday":
                return authored_day - timedelta(days=1)
            case "today":
                return authored_day
            case "tomorrow":
                return authored_day + timedelta(days=1)
            case _:
                return date.fromisoformat(text)
    except (ValueError, OverflowError):
        return None


def _later_completed_clock(body: str, authored_at: datetime) -> str | None:
    authored_day = authored_at.astimezone(_BRUSSELS).date()
    for sentence in re.split(r"(?<=[.!?;])\s+|\n+", body):
        if sentence.rstrip().endswith("?") or _CONDITIONAL_LEAD.match(sentence):
            continue
        # A leading day qualifies the sentence; a day next to an event
        # qualifies that event. A modal in a separate clause does neither.
        # A coordinated bare predicate can still share the first predicate's modal.
        leading = _LEADING_EVENT_DAY.match(sentence)
        default_day = leading["day"] if leading else None
        for clause in _CLAUSE_BREAK.split(sentence):
            if _NON_ACTUAL_EVENT.search(clause):
                continue
            for match in _COMPLETED_EVENT_CLOCK.finditer(clause):
                day = _reported_day(match["before"] or match["after"] or default_day, authored_day)
                if day is None or day < authored_day:
                    continue
                clock = match["clock"]
                fmt = "%H:%M:%S" if clock.count(":") == 2 else "%H:%M"
                reported = _local_time(f"{day.isoformat()} {clock}", f"%Y-%m-%d {fmt}")
                if reported is not None and reported > authored_at:
                    return clock
    return None


def _teams(path: Path, raw: bytes) -> list[Record]:
    try:
        export = json.loads(raw.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        raise ValueError("Invalid Teams JSON export") from None
    messages = _object(export).get("messages")
    if not isinstance(messages, list):
        raise ValueError("Teams export has no message array")
    conversation = _text(export.get("channel")) or path.stem
    records = []
    for index, value in enumerate(messages):
        message = _object(value)
        identifier = _text(message.get("id"))
        locator = f"/messages/{index}"
        clock = _text(message.get("createdDateTime"))
        instant, zone = _explicit_time(clock)
        sender = _text(_object(_object(message.get("from")).get("user")).get("displayName"))
        payload = _object(message.get("body"))
        body = _text(payload.get("content"))
        metadata = {
            "attribution": _attribution(sender=sender),
            "message_id": identifier,
            "team": _text(export.get("team")),
            "content_type": _text(payload.get("contentType")),
            **_timing(clock, instant, zone),
        }
        if body is None:
            # Keep the addressed item inspectable even when it contains no usable text.
            metadata["parse_error"] = "Teams message has no text body"
            body = json.dumps(value, ensure_ascii=False)
        elif instant is not None and (event_clock := _later_completed_clock(body, instant)) is not None:
            metadata.update(time_uncertainty="source_event_clock_conflict", reported_event_time_text=event_clock)
        records.append(Record(locator, conversation, body, instant, clock, metadata))
    return records


def _no_eol(text: str) -> str:
    return text.removesuffix("\r\n") if text.endswith("\r\n") else text.removesuffix("\n").removesuffix("\r")


def _line_locator(first: int, last: int) -> str:
    return f"L{first}" if first == last else f"L{first}-L{last}"


def _segmented(lines: list[str], start: int, pattern: re.Pattern):
    """Yield the precise physical line range and the timestamp prefix of each entry."""
    first = start
    match = None
    for index in range(start, len(lines)):
        next_match = pattern.match(_no_eol(lines[index]))
        if next_match is not None:
            if index > first:
                yield first, index, match
            first, match = index, next_match
    if first < len(lines):
        yield first, len(lines), match


def _line_body(lines: list[str], first: int, end: int, column: int = 0) -> str:
    if end == first + 1:
        return _no_eol(lines[first][column:])
    return lines[first][column:] + "".join(lines[first + 1:end - 1]) + _no_eol(lines[end - 1])


def _chat(path: Path, lines: list[str], *, whatsapp: bool) -> list[Record]:
    start = 0
    conversation = path.stem
    if whatsapp:
        conversation = conversation.removeprefix("WhatsApp Chat - ")
    else:
        header = re.fullmatch(r"# Cisco Jabber persistent chat export - room: (.+?) - \[SYNTHETIC.*\]", _no_eol(lines[0]))
        if header is not None:
            conversation, start = header[1], 1
    records = []
    pattern = _WHATSAPP if whatsapp else _JABBER
    author_pattern = re.compile(r"([^:]+): ") if whatsapp else re.compile(r"<([^>]+)> ")
    for first, end, match in _segmented(lines, start, pattern):
        locator = _line_locator(first + 1, end)
        if match is None:
            if any(line.strip() for line in lines[first:end]):
                records.append(_unparsed(locator, conversation, _line_body(lines, first, end), "Unrecognized chat entry"))
            continue
        clock = match["clock"]
        if whatsapp:
            fmt = "%d/%m/%Y, %H:%M:%S" if clock.count(":") == 2 else "%d/%m/%Y, %H:%M"
        else:
            fmt = "%Y-%m-%d %H:%M:%S"
        instant = _local_time(clock, fmt)
        text = match["text"]
        created = re.fullmatch(r'([^:]+?) created group "[^"\r\n]+"', text) if whatsapp else None
        system = whatsapp and (text.startswith("Messages and calls are end-to-end encrypted.") or created is not None)
        author = author_pattern.match(text) if not system else None
        sender = author[1] if author else None
        column = match.start("text") + (author.end() if author else 0)
        body = _line_body(lines, first, end, column)
        metadata = {"attribution": _attribution(sender=sender), **_timing(clock, instant, _BRUSSELS.key)}
        if system:
            metadata["record_kind"] = "system"
            if created is not None:
                metadata["attribution"] = _attribution(actor=created[1])
        if whatsapp:
            unavailable = [_payload("photo", item["name"], item[0].removesuffix("\r"), "not_in_export") for item in _PHOTO.finditer(body)]
            if unavailable:
                metadata["unavailable"] = unavailable
        records.append(Record(locator, conversation, body, instant, clock, metadata))
    return records


def _unparsed(locator: str, conversation: str, body: str, reason: str) -> Record:
    return Record(locator, conversation, body, None, None, {
        "attribution": _attribution(), "parse_error": reason, **_timing(None, None, None),
    })


def _call(path: Path, lines: list[str]) -> list[Record]:
    clock = None
    roles = {"caller": None, "recipient": None, "logger": None}
    role_fields = {"From": "caller", "To": "recipient", "Logged by": "logger"}
    metadata: dict = {"record_kind": "call_note"}
    for index, line in enumerate(lines):
        line = _no_eol(line)
        if re.fullmatch(r"-{5,}", line):
            if index + 1 < len(lines):
                metadata["summary_locator"] = _line_locator(index + 2, len(lines))
            break
        note = re.fullmatch(r"CALL NOTE\s+[—–-]\s+(.*)", line)
        if note is not None:
            clock = note[1] or None
        key, sep, value = line.partition(":")
        if sep and key in role_fields:
            roles[role_fields[key]] = value.strip() or None
        elif sep and key == "Medium":
            metadata["medium"] = value.strip()
    if "summary_locator" not in metadata:
        metadata["parse_error"] = "Call note has no delimited summary"
    instant = _local_time(clock, "%Y-%m-%d %H:%M")
    metadata.update(attribution=_attribution(**roles), **_timing(clock, instant, _BRUSSELS.key))
    # The citation text is the complete original record, not a reconstruction of its header.
    return [Record(_line_locator(1, len(lines)), path.stem, _line_body(lines, 0, len(lines)), instant, clock, metadata)]


def _transcript(path: Path, lines: list[str]) -> list[Record]:
    start = 0
    conversation = path.stem
    header_clock = None
    header_locator = None
    for index, line in enumerate(lines):
        line = _no_eol(line)
        if line.startswith("[SYNTHETIC ") or not line.strip():
            continue
        header = re.fullmatch(r"AUTOMATIC TRANSCRIPT \([^)]+\) — (.+?) — (.*)", line)
        if header is not None:
            conversation, header_clock = header.groups()
            start = index + 1
            header_locator = _line_locator(index + 1, index + 1)
        break
    briefing_time = _local_time(header_clock, "%Y-%m-%d %H:%M")
    records = []
    for first, end, match in _segmented(lines, start, _TURN):
        locator = _line_locator(first + 1, end)
        if match is None:
            if any(line.strip() for line in lines[first:end]):
                records.append(_unparsed(locator, conversation, _line_body(lines, first, end), "Unrecognized transcript entry"))
            continue
        speaker = re.match(r"([^:]+): ", match["text"])
        column = match.start("text") + (speaker.end() if speaker else 0)
        clock = match["clock"]
        # The export dates the briefing, not publication of the transcript.
        turn_time = _local_time(f"{header_clock[:10]} {clock}", "%Y-%m-%d %H:%M:%S") if briefing_time else None
        metadata = {
            "attribution": _attribution(speaker=speaker[1] if speaker else None),
            "briefing_locator": header_locator,
            "briefing_time_text": header_clock,
            "transcript_time_text": clock,
            "transcript_time": turn_time.isoformat() if turn_time else None,
            "transcript_timezone": _BRUSSELS.key,
            "time_uncertainty": "transcript_availability_unknown",
        }
        records.append(Record(locator, conversation, _line_body(lines, first, end, column), None, None, metadata))
    return records


def _email_parts(message: EmailMessage):
    """Yield MIME part numbers, excluding attached message subtrees."""
    pending = [("1", message)]
    while pending:
        number, part = pending.pop()
        yield number, part
        if part.get_content_maintype() == "multipart" and not part.is_attachment():
            children = list(enumerate(part.iter_parts(), 1))
            pending.extend((f"{number}.{index}", child) for index, child in reversed(children))


def _email(path: Path, raw: bytes) -> list[Record]:
    message = BytesParser(policy=policy.default).parsebytes(raw)
    # The corpus has no Message-ID. A subject or a guessed reply relationship is not an identity.
    clock = next((value for key, value in message.raw_items() if key.lower() == "date"), None)
    instant, zone = _explicit_time(clock, rfc822=True)
    from_header = message["From"]
    addresses = from_header.addresses if from_header else ()
    sender = addresses[0] if len(addresses) == 1 else None
    metadata = {
        "attribution": _attribution(
            sender=(sender.display_name or None) if sender else None,
            sender_email=(sender.addr_spec or None) if sender else None,
            sender_header=str(from_header) if from_header else None,
            recipient=str(message["To"]) if message["To"] else None,
            cc=str(message["Cc"]) if message["Cc"] else None,
        ),
        "subject": str(message["Subject"]) if message["Subject"] else None,
        "message_id": str(message["Message-ID"]) if message["Message-ID"] else None,
        **_timing(clock, instant, zone),
    }
    body_part = message.get_body(preferencelist=("plain",))
    parts = list(_email_parts(message))
    if body_part is None:
        metadata["parse_error"] = "Email has no text/plain body"
        return [Record("headers", path.stem, "", instant, clock, metadata)]
    locator = "mime:" + next(number for number, part in parts if part is body_part)
    try:
        body = body_part.get_content(errors="strict")
    except (UnicodeError, LookupError):
        metadata["parse_error"] = "Email text body could not be decoded"
        return [Record(locator, path.stem, "", instant, clock, metadata)]
    if message.defects or body_part.defects:
        metadata["parse_error"] = "Email is malformed"
    elif not body.strip():
        metadata["parse_error"] = "Email text body is empty"
    unavailable = []
    if not any(part.is_attachment() or part.get_filename() for _, part in parts):
        for reference in _ATTACHMENT_REFERENCES:
            if reference in body:
                unavailable.append(_payload("attachment", reference, reference, "not_in_message"))
    if reference := _INLINE_REFERENCE.search(body):
        promised = re.findall(r"NL|FR", reference["languages"].upper())
        remainder = _MAIL_FOOTER.split(body[reference.end():], maxsplit=1)[0]
        sections = list(_TRANSLATION_SECTION.finditer(remainder))
        supplied = {
            (section["bracketed"] or section["label"]).upper()
            for section, end in zip(sections, [*(s.start() for s in sections[1:]), len(remainder)])
            if remainder[section.end():end].strip()
        }
        if missing := [language for language in promised if language not in supplied]:
            unavailable.append(_payload("inline_translation", "/".join(missing), reference[0], "not_in_message_body"))
    if unavailable:
        metadata["unavailable"] = unavailable
    return [Record(locator, path.stem, body, instant, clock, metadata)]


def parse_source(path: Path, channel: str, raw: bytes) -> list[Record]:
    """Parse an artifact without reading companion files or fabricating missing evidence."""
    if channel == "teams":
        return _teams(path, raw)
    if channel == "email":
        return _email(path, raw)
    if channel not in {"whatsapp", "jabber", "calls", "transcripts"}:
        raise ValueError("Unsupported conversational source channel")
    try:
        lines = list(StringIO(raw.decode("utf-8-sig"), newline=""))
    except UnicodeDecodeError:
        raise ValueError("Conversational text export is not UTF-8") from None
    if not any(line.strip() for line in lines):
        raise ValueError("Conversational text export is empty")
    if channel == "calls":
        return _call(path, lines)
    if channel == "transcripts":
        records = _transcript(path, lines)
    else:
        records = _chat(path, lines, whatsapp=channel == "whatsapp")
    if not records:
        raise ValueError("Conversational text export has no entries")
    return records
