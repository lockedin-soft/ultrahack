"""Deterministic readers for document and message-export evidence."""

from __future__ import annotations

import csv
import re
from datetime import time
from html.parser import HTMLParser
from io import BytesIO, StringIO
from pathlib import Path
from zoneinfo import ZoneInfo

from pypdf import PdfReader
from pypdf.errors import PyPdfError

from .import_sources import Record, _attribution, _explicit_time, _line_locator, _local_time, _no_eol, _timing


_LOCAL_ISO_CLOCK = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?")


def _clock(text: str | None, zone: ZoneInfo):
    instant, offset = _explicit_time(text)
    if instant is None and text and _LOCAL_ISO_CLOCK.fullmatch(text):
        fmt = "%Y-%m-%d %H:%M" + (":%S" if len(text) == 19 else "")
        return _local_time(text.replace("T", " "), fmt, zone), zone.key
    return instant, offset


_CSV_COLUMNS = {
    frozenset(("timestamp", "platform", "account", "lang", "text", "label")): "social_post",
    frozenset(("timestamp", "system", "audience", "lang", "text", "label")): "sms_broadcast",
}


def read_csv(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    reader = csv.reader(StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    try:
        header = next(reader)
    except (StopIteration, csv.Error) as exc:
        raise ValueError("CSV has no readable export header") from exc
    kind = _CSV_COLUMNS.get(frozenset(header))
    if kind is None or len(header) != len(set(header)):
        raise ValueError("CSV has unrecognized export headers")
    records = []
    while True:
        first = reader.line_num + 1
        try:
            row = next(reader)
        except StopIteration:
            break
        except csv.Error:
            # After a broken quoted field the next record boundary is unknown.
            records.append(Record(f"row:{first}", path.stem, "", None, None, {
                "source_kind": kind, "parse_error": "Malformed CSV record; remaining rows not recovered",
            }))
            break
        if not row:
            continue
        locator = f"row:{first}"
        metadata = {"source_kind": kind, "lines": _line_locator(first, reader.line_num)}
        if len(row) != len(header):
            metadata["parse_error"] = "CSV record does not match export headers"
            records.append(Record(locator, path.stem, "", None, None, metadata))
            continue
        fields = dict(zip(header, row))
        clock = fields.pop("timestamp") or None
        body = fields.pop("text")
        instant, zone = _clock(clock, local_zone)
        message_roles = ({"sender": fields["account"] or None} if kind == "social_post" else
                         {"system": fields["system"] or None, "recipient": fields["audience"] or None})
        metadata.update(fields, attribution=_attribution(**message_roles), **_timing(clock, instant, zone))
        if not body.strip():
            metadata["parse_error"] = "CSV record has no message text"
        records.append(Record(locator, path.stem, body, instant, clock, metadata))
    return records


_NOTE_HEADER = re.compile(
    r"(?P<title>.+?)\s+[—–-]\s+"
    r"(?P<clock>(?:\d{4}-\d{2}-\d{2}\b|\d{1,2}:\d{2}\b).*?)\s+[—–-]\s+(?P<author>.+)"
)
_NOTE_SNAPSHOT_TITLE = re.compile(r"\b(?:snapshot|export)\b|\bcopy(?:\s*\(|$)", re.I)
_NOTE_BODY_CLOCK = re.compile(r"(?<![\w:])([01]?\d|2[0-3])[:hu]([0-5]\d)(?::([0-5]\d))?(?![\w:])", re.I)


def _later_note_clocks(body: str, segments: list[dict], header_end: int, header_time: time) -> list[dict]:
    # A clock later than the export header may be a plan, another day, or
    # an actual update. Keep the token; none of those readings fixes availability.
    return [
        {"locator": segment["locator"], "text": match[0]}
        for segment in segments if segment["start"] >= header_end
        for match in _NOTE_BODY_CLOCK.finditer(body, segment["start"], segment["end"])
        if time(*(int(part or 0) for part in match.groups())) > header_time
    ]


def read_notes(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    body = raw.decode("utf-8-sig")
    if not body.strip():
        raise ValueError("Notes contain no text")
    lines = StringIO(body, newline="")
    segments = []
    start = 0
    header = None
    seen_header = False
    header_end = 0
    for number, line in enumerate(lines, 1):
        text = _no_eol(line)
        if not seen_header and text.strip() and not re.fullmatch(r"\s*\[.*\]\s*", text):
            seen_header = True
            header = _NOTE_HEADER.fullmatch(text.strip())
            header_end = start + len(line)
        end = start + len(text)
        if end > start:
            segments.append({"locator": f"L{number}", "start": start, "end": end})
        start += len(line)
    clock = header["clock"] if header else None
    instant, zone = _clock(clock, local_zone)
    metadata = {
        "source_kind": "notes", "segments": segments,
        "attribution": _attribution(sender=header["author"] if header else None),
        **_timing(clock, instant, zone),
    }
    if header:
        metadata["title"] = header["title"]
        if _NOTE_SNAPSHOT_TITLE.search(header["title"]):
            metadata["snapshot"] = path.name
            metadata["snapshot_time_text"] = clock
            if instant is not None:
                later = _later_note_clocks(body, segments, header_end, instant.astimezone(local_zone).time())
                if later:
                    metadata.update(time_uncertainty="source_event_clock_conflict", later_clocks=later)
    return [Record(_line_locator(1, number), path.stem, body, instant, clock, metadata)]


_PDF_ERRORS = (PyPdfError, ValueError, TypeError, KeyError, IndexError, AttributeError, NotImplementedError)
_PDF_UPDATE = re.compile(
    r"^[ \t]*Updated[ \t:]+(?P<clock>(?:[A-Za-z]+,\s+)?(?P<day>\d{1,2})\s+"
    r"(?P<month>[A-Za-z]+)\s+(?P<year>\d{4})\s+(?P<hm>\d{2}:\d{2}:\d{2}))"
    r"(?:[ \t]+by[ \t]+(?P<author>[^\r\n]+))?[ \t]*$", re.IGNORECASE | re.MULTILINE,
)
_MONTHS = "January February March April May June July August September October November December".lower().split()
_PDF_ATTACHMENT_SECTION = re.compile(r"^[ \t]*Attachments[ \t]*:?[ \t]*(?:\r?\n|\Z)(?P<text>.*)", re.M | re.I | re.S)
_PDF_NO_ATTACHMENTS = re.compile(r"\s*(?:No attachments(?: have been added to this cell)?\.?|None\.?)\s*", re.I)


def read_pdf(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    try:
        reader = PdfReader(BytesIO(raw))
        if reader.is_encrypted:
            raise ValueError("Encrypted PDFs are not supported")
        page_count = len(reader.pages)
    except _PDF_ERRORS as exc:
        raise ValueError(f"PDF could not be opened: {exc}") from exc
    if not page_count:
        raise ValueError("PDF has no pages")

    shared = {"source_kind": "eecomm_snapshot", "snapshot": path.name}
    unsupported = []
    try:
        info = reader.metadata or {}
        for field, key in (("/Title", "title"), ("/CreationDate", "pdf_creation_time_text"),
                           ("/ModDate", "pdf_modification_time_text")):
            value = info.get(field)
            if isinstance(value, str):
                shared[key] = value
    except _PDF_ERRORS:
        unsupported.append("PDF document metadata could not be read")
    try:
        names = []
        has_attachments = bool(reader.root_object.get("/AF"))
        for entry in reader.attachment_list:
            has_attachments = True
            if isinstance(entry.name, str):
                names.append(entry.name)
        if names:
            shared["attachments"] = names
        if has_attachments:
            unsupported.append("PDF embedded attachments were not recovered")
    except _PDF_ERRORS:
        unsupported.append("PDF attachments could not be inspected or recovered")

    pages = []
    for number in range(1, page_count + 1):
        metadata = {"page": number}
        try:
            page = reader.pages[number - 1]
            body = page.extract_text().strip()
        except _PDF_ERRORS:
            body = ""
            metadata["parse_error"] = "PDF page text could not be extracted"
        else:
            if not body:
                metadata["parse_error"] = "PDF page is blank or image-only; no OCR was performed"
            try:
                if page.get("/AF") or any(
                    annot.get_object().get("/Subtype") == "/FileAttachment" for annot in (page.annotations or ())
                ):
                    metadata["unsupported_content"] = ["PDF page attachments were not recovered"]
            except _PDF_ERRORS:
                metadata["unsupported_content"] = ["PDF page attachments could not be inspected or recovered"]
            if body:
                try:
                    if len(page.images):
                        metadata.setdefault("unsupported_content", []).append("PDF page images were not read; no OCR was performed")
                except _PDF_ERRORS:
                    metadata.setdefault("unsupported_content", []).append("PDF page images could not be inspected")
            section = _PDF_ATTACHMENT_SECTION.search(body)
            if section and not _PDF_NO_ATTACHMENTS.fullmatch(section["text"]):
                metadata.setdefault("unsupported_content", []).append("PDF attachment section contents were not recovered")
        pages.append((body, metadata))

    # The export's snapshot header precedes section-local updates. PDF producer
    # timestamps and the filename are retained as metadata, not authored time.
    first_page = pages[0][0]
    update = _PDF_UPDATE.search(first_page)
    clock = instant = author = zone = None
    if update:
        clock = update["clock"]
        author = update["author"]
        month = update["month"].lower()
        if month in _MONTHS:
            iso = f"{update['year']}-{_MONTHS.index(month) + 1:02d}-{int(update['day']):02d} {update['hm']}"
            instant, zone = _clock(iso, local_zone)
        shared["snapshot_time_text"] = clock
    shared.update(attribution=_attribution(sender=author), **_timing(clock, instant, zone))
    return [Record(f"page:{metadata['page']}", path.stem, body, instant, clock, {
        **shared, **metadata,
        **({"unsupported_content": [*unsupported, *metadata.get("unsupported_content", [])]} if unsupported else {}),
    }) for body, metadata in pages]


_HTML_BLOCKS = frozenset("address article aside blockquote dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split())
_HTML_VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
_HTML_HIDDEN = frozenset("head title script style template noscript".split())
_HTML_MEDIA = {"img", "picture", "svg", "audio", "video", "object", "embed", "iframe", "canvas"}
_HIDDEN_STYLE = re.compile(r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)", re.I)
_HTML_UPDATE = re.compile(r"^(?:updated|update|mise à jour|bijgewerkt|update om)\s*:?\s+(?P<clock>\d{1,2}[:h]\d{2}(?::\d{2})?)\b", re.I)
_HTML_WHITESPACE = re.compile(r"[\t\n\f\r ]+")


class _Article(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, bool]] = []
        self.parts: list[tuple[str, bool, str]] = []
        self.pending: list[str] = []
        self.meta: dict[str, str] = {}
        self.media: set[str] = set()
        self.lang = None
        self.title: list[str] = []
        self.header_clock = None

    def _flush(self):
        if not self.pending:
            return
        text = _HTML_WHITESPACE.sub(" ", "".join(self.pending)).strip(" ")
        self.pending.clear()
        if text:
            tags = [tag for tag, _ in self.stack]
            tag = next((tag for tag in reversed(tags) if tag in _HTML_BLOCKS), "")
            self.parts.append((tag, "header" in tags, text))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "html":
            self.lang = attrs.get("lang")
        if tag == "meta":
            key = attrs.get("property") or attrs.get("name") or attrs.get("itemprop")
            if key and attrs.get("content"):
                self.meta.setdefault(key.lower(), attrs["content"])
        hidden = ((self.stack and self.stack[-1][1]) or tag in _HTML_HIDDEN or "hidden" in attrs
                  or bool(_HIDDEN_STYLE.search(attrs.get("style") or "")))
        if not hidden:
            if tag in _HTML_MEDIA:
                self.media.add(tag)
            if tag in _HTML_BLOCKS:
                self._flush()
            if tag == "br":
                self.pending.append("\n")
            if tag == "time" and (clock := attrs.get("datetime")):
                marker = (attrs.get("itemprop") or "").lower()
                if marker in ("datepublished", "datemodified"):
                    self.meta.setdefault(marker, clock)
                elif self.header_clock is None and any(t == "header" for t, _ in self.stack):
                    self.header_clock = clock
        if tag not in _HTML_VOID:
            # Paragraph and list-item end tags are optional in HTML.
            if self.stack and ((tag in _HTML_BLOCKS and self.stack[-1][0] == "p")
                               or (tag == "li" and self.stack[-1][0] == "li")):
                self.stack.pop()
            self.stack.append((tag, bool(hidden)))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in _HTML_VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                if any(t in _HTML_BLOCKS and not hidden for t, hidden in self.stack[i:]):
                    self._flush()
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self.stack and self.stack[-1][1]:
            if self.stack[-1][0] == "title" and any(tag == "head" for tag, _ in self.stack):
                self.title.append(data)
        else:
            self.pending.append(data)

    def close(self):
        super().close()
        self._flush()


def read_html(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    article = _Article()
    try:
        article.feed(raw.decode("utf-8-sig"))
        article.close()
    except (ValueError, AssertionError) as exc:
        raise ValueError("HTML could not be parsed") from exc
    if not article.parts:
        raise ValueError("HTML contains no visible text")

    meta = article.meta
    title = next((text for tag, _, text in article.parts if tag == "h1"), None)
    outlet = next((text for tag, header, text in article.parts if header and tag == "h3"), None)
    published = meta.get("article:published_time") or meta.get("datepublished") or article.header_clock
    modified = meta.get("article:modified_time") or meta.get("datemodified")
    update_label = next((text for _, header, text in article.parts if header and _HTML_UPDATE.match(text)), None)
    if not modified and update_label:
        modified = _HTML_UPDATE.match(update_label)["clock"]
    draft = (meta.get("status", "").casefold() == "draft" or any(
        re.match(r"^\s*(?:\[draft\]|draft\s*$)", text, re.I)
        or ((header or tag in ("h1", "h2")) and re.match(r"^\s*draft\s*[:—–-]", text, re.I))
        for tag, header, text in article.parts
    ))
    source = {
        "source_kind": "press_article", "title": title or "".join(article.title).strip() or None,
        "outlet": meta.get("og:site_name") or outlet, "lang": article.lang,
        "published_time_text": published, "modified_time_text": modified, "update_label": update_label,
        "attribution": _attribution(sender=meta.get("author")),
    }
    if draft:
        source["draft"] = True
    if article.media:
        source["unsupported_content"] = ["HTML embedded content was not recovered: " + ", ".join(sorted(article.media))]
    groups = [[]]
    clocks = [published]
    for number, (_, header, text) in enumerate(article.parts, 1):
        if not header and (match := _HTML_UPDATE.match(text)):
            groups.append([])
            clocks.append(match["clock"])
        groups[-1].append((f"paragraph:{number}", text))
    if len(groups) == 1 and modified:
        # An updated snapshot cannot all be placed at the original publication time.
        clocks[0] = modified
    records = []
    for group, clock in zip(groups, clocks):
        if not group:
            continue
        instant, zone = _clock(clock, local_zone)
        segments = []
        start = 0
        for locator, text in group:
            end = start + len(text)
            segments.append({"locator": locator, "start": start, "end": end})
            start = end + 1
        records.append(Record(group[0][0], path.stem, "\n".join(text for _, text in group), instant, clock, {
            **source, **_timing(clock, instant, zone), "segments": segments,
        }))
    return records
