"""Deterministic, locator-preserving readers for Office Open XML evidence."""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime, time
from io import BytesIO
from pathlib import Path
from posixpath import basename, dirname, join, normpath
import re
from xml.etree.ElementTree import Element
from zipfile import BadZipFile, ZipFile
from zoneinfo import ZoneInfo

from defusedxml.ElementTree import fromstring, iterparse
from defusedxml.common import DefusedXmlException
from openpyxl.reader.excel import ExcelReader
from openpyxl.styles.numbers import BUILTIN_FORMATS_MAX_SIZE, STRIP_RE, builtin_format_code, is_datetime
from openpyxl.styles.stylesheet import apply_stylesheet
from openpyxl.utils.cell import get_column_letter, quote_sheetname
from openpyxl.worksheet._reader import WorkSheetParser
from openpyxl.xml.constants import SHEET_MAIN_NS

from .import_sources import Record, _explicit_time, _local_time, _timing


_X = f"{{{SHEET_MAIN_NS}}}"
_FORMAT_ERRORS = (BadZipFile, DefusedXmlException, SyntaxError, KeyError, ValueError, OSError)
_CELL_ERRORS = (IndexError, OverflowError, TypeError, ValueError)
_CLOCK_LABEL = re.compile(
    r"(?:date(?:[ /&]+(?:and )?time)?|time(?:stamp| of (?:issue|publication|notification))?|"
    r"date de publication|heure(?: de publication)?|datum|tijd|issued(?: at)?|published(?: at)?)",
    re.IGNORECASE,
)
_HOUR = r"(?:[01]?\d|2[0-3])[:hu][0-5]\d(?::[0-5]\d(?:\.\d+)?)?"
_DAY = r"(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4})"
_CLOCK = rf"(?:{_DAY}(?:[ T]+{_HOUR}(?:\s*(?:Z|[+-]\d{{2}}:?\d{{2}}))?)?|{_HOUR})"
_DATELINE = re.compile(rf"\S.*?\s+[—–-]\s+(?P<clock>{_CLOCK})\s*$")
_DRAFT = re.compile(r"(?:draft(?:\s+copy)?(?:\s*[-–—:]\s*.*)?|(?:not for|do not) distribut(?:e|ion))[.!]?",
                    re.IGNORECASE)
_WORD_UNSUPPORTED = {"altChunk", "drawing", "object", "pict", "txbxContent", "commentReference",
                     "footnoteReference", "endnoteReference", "AlternateContent", "subDoc"}


def _clock_info(clock: str | None, local_zone: ZoneInfo) -> tuple[datetime | None, dict]:
    zone = None
    instant = None
    if clock:
        text = clock.strip()
        full = re.fullmatch(rf"(?P<day>{_DAY})[ T]+(?P<hour>{_HOUR})(?:\s*(?P<offset>Z|[+-]\d{{2}}:?\d{{2}}))?", text)
        if full:
            day = full["day"]
            hour = full["hour"].replace("h", ":").replace("u", ":")
            day_format = "%d/%m/%Y" if "/" in day else "%Y-%m-%d"
            clock_format = "%H:%M" + (":%S" if hour.count(":") == 2 else "")
            if "." in hour:
                clock_format += ".%f"
            try:
                if full["offset"]:
                    naive = datetime.strptime(f"{day} {hour}", f"{day_format} {clock_format}")
                    instant, zone = _explicit_time(f"{naive.isoformat()}{full['offset']}")
                else:
                    zone = local_zone.key
                    instant = _local_time(f"{day} {hour}", f"{day_format} {clock_format}", local_zone)
            except (ValueError, OverflowError):
                pass
    return instant, _timing(clock, instant, zone)


def _add_piece(pieces: list[str], segments: list[dict], locator: str, text: str, separator: str) -> None:
    start = segments[-1]["end"] + len(separator) if segments else 0
    pieces.append(text)
    segments.append({"locator": locator, "start": start, "end": start + len(text)})


def _mark_unsupported(records: list[Record], start: int, locator: str, conversation: str,
                      metadata: dict, unsupported: list[str]) -> None:
    if not unsupported:
        return
    if start == len(records):
        records.append(Record(locator, conversation, "", None, None, {
            **metadata, "unsupported_content": unsupported, "parse_error": "Unsupported Office content",
        }))
    else:
        first = records[start]
        records[start] = replace(first, metadata={
            **first.metadata,
            "unsupported_content": list(dict.fromkeys(first.metadata.get("unsupported_content", []) + unsupported)),
        })


def _cell_text(value: object) -> str:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    return str(value)


def _styled_value(reader: ExcelReader, cell: Element, parsed: dict) -> object:
    value = parsed["value"]
    if not isinstance(value, datetime) or cell.get("t", "n") != "n":
        return value
    workbook = reader.wb
    format_id = workbook._cell_styles[parsed["style_id"]].numFmtId
    pattern = (builtin_format_code(format_id) if format_id < BUILTIN_FORMATS_MAX_SIZE
               else workbook._number_formats[format_id - BUILTIN_FORMATS_MAX_SIZE])
    kind = is_datetime(STRIP_RE.sub("", pattern.split(";", 1)[0].lower())) if pattern else None
    if kind == "date":
        return value.date()
    if kind == "time":
        return value.time()
    return value


def _select_clock(candidates: list[tuple[str, str]], leading: str | None = None) -> str | None:
    if not candidates:
        return leading
    if len(candidates) == 1:
        return candidates[0][1]
    fields = dict(candidates)
    day = fields.get("date", fields.get("datum", ""))
    hour = fields.get("time", fields.get("tijd", ""))
    if len(candidates) == 2 and re.fullmatch(_DAY, day.strip()) and re.fullmatch(_HOUR, hour.strip()):
        return f"{day} {hour}"
    # Multiple independently labeled clocks do not identify a unique source timestamp.
    return " | ".join(value for _, value in candidates)


def _sheet_rows(reader: ExcelReader, target: str, sheet_name: str, sheet_state: str,
                local_zone: ZoneInfo, records: list[Record]) -> None:
    prefix = f"{quote_sheetname(sheet_name)}!"
    metadata = {"source_kind": "workbook", "sheet": sheet_name, "sheet_state": sheet_state}
    first = len(records)
    unsupported: list[str] = []
    clock_columns: dict[int, str] = {}
    with reader.archive.open(target) as part:
        # The pinned openpyxl parser handles shared strings/formulas and Excel's date system.
        # Drive it one authored cell at a time: dense iter_rows() fills sparse gaps, and
        # a fully loaded workbook loses both formula caches and per-sheet recovery.
        parser = WorkSheetParser(part, reader.shared_strings, epoch=reader.wb.epoch,
                                 date_formats=reader.wb._date_formats, timedelta_formats=reader.wb._timedelta_formats)
        parents: list[Element] = []
        try:
            for event, node in iterparse(part, events=("start", "end"), forbid_dtd=True):
                if event == "start":
                    parents.append(node)
                    if len(parents) == 1 and node.tag != _X + "worksheet":
                        raise ValueError("Invalid worksheet root")
                    continue
                parents.pop()
                if node.tag == _X + "tabColor" and len(parents) == 2 and parents[-1].tag == _X + "sheetPr":
                    metadata["tab_color"] = dict(node.attrib)
                elif len(parents) == 1 and node.tag.removeprefix(_X) in {
                    "drawing", "legacyDrawingHF", "oleObjects", "controls", "picture", "extLst", "pivotTableParts",
                }:
                    unsupported.append(f"{target}#{node.tag.removeprefix(_X)}")
                elif len(parents) == 1 and node.tag == _X + "headerFooter" and any(
                    child.text and child.text.strip() for child in node
                ):
                    unsupported.append(f"{target}#headerFooter")
                elif len(parents) == 2 and parents[-1].tag == _X + "sheetData" and node.tag == _X + "row":
                    try:
                        _sheet_row(reader, parser, node, prefix, sheet_name, metadata, clock_columns, local_zone, records)
                    except (ValueError, OverflowError) as exc:
                        row = node.get("r", str(parser.row_counter + 1))
                        records.append(Record(f"{prefix}{row}:{row}", sheet_name, "", None, None, {
                            **metadata, "parse_error": f"Unable to read worksheet row: {exc}",
                        }))
                    parents[-1].remove(node)
        except _FORMAT_ERRORS as exc:
            records.append(Record(prefix + "*", sheet_name, "", None, None, {
                **metadata, "parse_error": f"Unable to read worksheet {target}: {exc}",
            }))
    _mark_unsupported(records, first, prefix + "*", sheet_name, metadata, unsupported)
    if first == len(records):
        records.append(Record(prefix + "*", sheet_name, "", None, None, {**metadata, "record_kind": "system"}))


def _sheet_row(reader: ExcelReader, parser: WorkSheetParser, node: Element, prefix: str, sheet_name: str,
               metadata: dict, clock_columns: dict[int, str], local_zone: ZoneInfo, records: list[Record]) -> None:
    parser.row_counter = int(node.get("r", parser.row_counter + 1))
    parser.col_counter = 0
    pieces: list[str] = []
    segments: list[dict] = []
    formulas: dict[str, dict] = {}
    errors: list[Record] = []
    candidates: list[tuple[str, str]] = []
    leading = None
    for cell in node.findall(_X + "c"):
        coordinate = cell.get("r") or f"{get_column_letter(parser.col_counter + 1)}{parser.row_counter}"
        locator = prefix + coordinate
        authored_formula = cell.find(_X + "f")
        try:
            parsed = parser.parse_cell(cell)
            if authored_formula is not None:
                value = parsed["value"]
                formula = value if isinstance(value, str) else getattr(value, "text", None)
                raw_cache = cell.findtext(_X + "v")
                cache = None
                if raw_cache not in (None, ""):
                    parser.data_only = True
                    parser.col_counter = parsed["column"] - 1
                    try:
                        cache = _styled_value(reader, cell, parser.parse_cell(cell))
                    finally:
                        parser.data_only = False
                formulas[locator] = {"formula": formula, "attributes": authored_formula.attrib,
                                     "cached_value": _cell_text(cache) if cache is not None else raw_cache or None,
                                     "cached_raw": raw_cache or None}
                text = formula if formula and formula != "=" else ""
                if cache is not None:
                    text = f"{text}\n{_cell_text(cache)}" if text else _cell_text(cache)
                value = None  # A calculated value is not an authored source clock.
            else:
                value = _styled_value(reader, cell, parsed)
                text = _cell_text(value) if value is not None else ""
        except _CELL_ERRORS as exc:
            expression = authored_formula.text if authored_formula is not None else None
            text = "\n".join(filter(None, (f"={expression}" if expression else None, cell.findtext(_X + "v"))))
            errors.append(Record(locator, sheet_name, text, None, None, {
                **metadata, "row": parser.row_counter, "parse_error": f"Unable to read cell {coordinate}: {exc}",
            }))
            continue
        if text.strip():
            _add_piece(pieces, segments, locator, text, "\t")
            column = parsed["column"]
            if isinstance(value, str) and _CLOCK_LABEL.fullmatch(value.strip().rstrip(":")):
                clock_columns[column] = value.strip().rstrip(":").lower()
            elif column in clock_columns and value is not None:
                candidates.append((clock_columns[column], text))
            if column == 1 and (isinstance(value, (datetime, time)) or re.fullmatch(_HOUR, text.strip())):
                leading = text
    if not (pieces or formulas):
        records.extend(errors)
        return
    row = parser.row_counter
    clock = _select_clock(candidates, leading if not clock_columns else None)
    instant, timing = _clock_info(clock, local_zone)
    attrs = {**metadata, **timing, "row": row, "row_hidden": node.get("hidden") in ("1", "true"),
             "segments": segments}
    if formulas:
        attrs["formulas"] = formulas
    if not pieces:
        attrs["parse_error"] = "Formula cells have no readable expression or cached value"
    records.append(Record(f"{prefix}{row}:{row}", sheet_name, "\t".join(pieces), instant, clock, attrs))
    records.extend(errors)


def read_workbook(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    """Read authored cells by physical worksheet and row; never evaluate formulas."""
    records: list[Record] = []
    try:
        reader = ExcelReader(BytesIO(raw), read_only=True, keep_vba=False, keep_links=False)
        with reader.archive:
            reader.read_manifest()
            reader.read_strings()
            reader.read_workbook()
            apply_stylesheet(reader.archive, reader.wb)
            relationships = reader.parser.rels
            for sheet in reader.parser.sheets:
                prefix = f"{quote_sheetname(sheet.name)}!*"
                metadata = {"source_kind": "workbook", "sheet": sheet.name, "sheet_state": sheet.state}
                relationship = relationships.get(sheet.id)
                if relationship is None:
                    records.append(Record(prefix, sheet.name, "", None, None, {
                        **metadata, "parse_error": "Worksheet relationship missing",
                    }))
                    continue
                if relationship.Type.rsplit("/", 1)[-1] != "worksheet":
                    _mark_unsupported(records, len(records), prefix, sheet.name, metadata, [relationship.target])
                    continue
                try:
                    _sheet_rows(reader, relationship.target, sheet.name, sheet.state, local_zone, records)
                except _FORMAT_ERRORS as exc:
                    records.append(Record(prefix, sheet.name, "", None, None, {
                        **metadata, "parse_error": f"Unable to open worksheet {relationship.target}: {exc}",
                    }))
            unsupported = [name for name in reader.valid_files if (
                name.startswith(("xl/embeddings/", "xl/media/", "xl/charts/", "xl/drawings/", "xl/comments", "xl/threadedComments/",
                                 "xl/activeX/", "xl/ctrlProps/", "xl/externalLinks/", "xl/pivotCache/",
                                 "xl/queryTables/", "xl/model/")) or name in ("xl/vbaProject.bin", "xl/connections.xml")
            ) and not name.endswith("/")]
            _mark_unsupported(records, 0, "workbook", path.stem, {"source_kind": "workbook"}, unsupported)
    except _FORMAT_ERRORS + _CELL_ERRORS as exc:
        raise ValueError(f"Invalid Excel workbook: {exc}") from exc
    return records


def _relationships(archive: ZipFile, source: str) -> dict[str, tuple[str, str]]:
    rel_path = join(dirname(source), "_rels", basename(source) + ".rels")
    try:
        root = fromstring(archive.read(rel_path), forbid_dtd=True)
    except KeyError:
        return {}
    return {rel.attrib["Id"]: (rel.attrib["Type"].rsplit("/", 1)[-1],
                               normpath(join(dirname(source), rel.attrib["Target"])).lstrip("/"))
            for rel in root if rel.get("TargetMode") != "External"}


def _word_text(node: Element, ns: str, locator: str, unsupported: list[str]) -> str:
    tokens: list[str] = []
    pending = list(reversed(node))
    while pending:
        child = pending.pop()
        kind = child.tag.rsplit("}", 1)[-1]
        if kind in _WORD_UNSUPPORTED:
            unsupported.append(f"{locator}:{kind}")
        elif child.tag == ns + "t" or child.tag == ns + "delText":
            tokens.append(child.text or "")
        elif child.tag in {ns + "tab", ns + "ptab"}:
            tokens.append("\t")
        elif child.tag in {ns + "br", ns + "cr"}:
            tokens.append("\n")
        elif child.tag == ns + "noBreakHyphen":
            tokens.append("\u2011")
        elif child.tag == ns + "softHyphen":
            tokens.append("\u00ad")
        elif child.tag not in {ns + "pPr", ns + "rPr"}:
            pending.extend(reversed(child))
    return "".join(tokens)


def _word_children(node: Element, ns: str):
    """Office can wrap block-level elements in content controls or revision containers."""
    for child in node:
        if child.tag in {ns + "sdt", ns + "sdtContent", ns + "customXml", ns + "ins", ns + "del",
                         ns + "moveFrom", ns + "moveTo"}:
            yield from _word_children(child, ns)
        else:
            yield child


def _word_blocks(node: Element, ns: str, prefix: str, pieces: list[str], segments: list[dict],
                 unsupported: list[str], headings: list[tuple[str, bool]] | None = None,
                 fields: list[tuple[str, str]] | None = None) -> None:
    paragraph = table = 0
    for block in _word_children(node, ns):
        if block.tag == ns + "p":
            paragraph += 1
            locator = f"{prefix}p{paragraph}"
            text = _word_text(block, ns, locator, unsupported)
            if text:
                _add_piece(pieces, segments, locator, text, "\n")
                if headings is not None and text.strip():
                    style = block.find(f"{ns}pPr/{ns}pStyle")
                    headings.append((text, style is not None and style.get(ns + "val", "").lower().startswith("heading")))
        elif block.tag == ns + "tbl":
            table += 1
            table_locator = f"{prefix}tbl{table}"
            rows = (row for row in _word_children(block, ns) if row.tag == ns + "tr")
            for row_number, row in enumerate(rows, 1):
                cells = (cell for cell in _word_children(row, ns) if cell.tag == ns + "tc")
                cell_text = []
                for column, cell in enumerate(cells, 1):
                    start = len(pieces)
                    _word_blocks(cell, ns, f"{table_locator}/r{row_number}/c{column}/", pieces, segments, unsupported)
                    if fields is not None:
                        cell_text.append("\n".join(pieces[start:]))
                if fields is not None and len(cell_text) == 2:
                    fields.append((cell_text[0], cell_text[1]))
        elif block.tag.rsplit("}", 1)[-1] in _WORD_UNSUPPORTED:
            unsupported.append(f"{prefix}:{block.tag.rsplit('}', 1)[-1]}")


def _word_clock(headings: list[tuple[str, bool]], fields: list[tuple[str, str]]) -> tuple[str | None, bool]:
    clock = None
    draft = False
    release = False
    for text, heading in headings:
        text = text.strip()
        if _DRAFT.fullmatch(text):
            draft = release = True
        elif text.casefold() == "press release":
            release = True
        elif heading:
            break
        label, separator, value = text.partition(":")
        if separator and _CLOCK_LABEL.fullmatch(label.strip()):
            clock = clock or value.strip() or None
        elif release and (match := _DATELINE.fullmatch(text)):
            clock = clock or match["clock"]
    dates: dict[str, str] = {}
    for label, value in fields:
        label = label.strip().rstrip(":").lower()
        if label == "status" and _DRAFT.fullmatch(value.strip()):
            draft = True
        elif _CLOCK_LABEL.fullmatch(label) and value.strip():
            dates.setdefault(label, value)
    return clock or _select_clock(list(dates.items())), draft


def read_word(path: Path, raw: bytes, local_zone: ZoneInfo) -> list[Record]:
    """Read document paragraphs and tables, retaining the authored header and body."""
    pieces: list[str] = []
    segments: list[dict] = []
    headings: list[tuple[str, bool]] = []
    fields: list[tuple[str, str]] = []
    unsupported: list[str] = []
    failed_parts: list[Record] = []
    metadata = {"source_kind": "document"}
    try:
        with ZipFile(BytesIO(raw)) as archive:
            main = next((target for kind, target in _relationships(archive, "").values() if kind == "officeDocument"),
                        "word/document.xml")
            root = fromstring(archive.read(main), forbid_dtd=True)
            ns = root.tag.split("}")[0] + "}"
            if ns not in {"{http://schemas.openxmlformats.org/wordprocessingml/2006/main}",
                          "{http://purl.oclc.org/ooxml/wordprocessingml/main}"} or root.tag != ns + "document":
                raise ValueError("Invalid Word document root")
            body = root.find(ns + "body")
            if body is None:
                raise ValueError("Word document has no body")
            relations = _relationships(archive, main)
            headers: list[str] = []
            footers: list[str] = []
            for section in body.iter(ns + "sectPr"):
                for reference in section:
                    if reference.tag not in {ns + "headerReference", ns + "footerReference"}:
                        continue
                    dest = headers if reference.tag == ns + "headerReference" else footers
                    relation_id = next((value for key, value in reference.attrib.items() if key.endswith("}id")), "")
                    if relation_id not in relations:
                        unsupported.append(f"{main}#{reference.tag.rsplit('}', 1)[-1]}:{relation_id}")
                    elif (target := relations[relation_id][1]) not in dest:
                        dest.append(target)
            for target in [*headers, main, *footers]:
                if target == main:
                    _word_blocks(body, ns, main + "#", pieces, segments, unsupported, headings, fields)
                    continue
                try:
                    extra = fromstring(archive.read(target), forbid_dtd=True)
                    expected = ns + ("hdr" if target in headers else "ftr")
                    if extra.tag != expected:
                        raise ValueError("Invalid Word header or footer root")
                    _word_blocks(extra, ns, target + "#", pieces, segments, unsupported,
                                 headings if target in headers else None, fields if target in headers else None)
                except _FORMAT_ERRORS as exc:
                    failed_parts.append(Record(target, path.stem, "", None, None, {
                        **metadata, "parse_error": f"Unable to read Word part: {exc}",
                    }))
    except _FORMAT_ERRORS as exc:
        raise ValueError(f"Invalid Word document: {exc}") from exc
    clock, draft = _word_clock(headings, fields)
    instant, timing = _clock_info(clock, local_zone)
    records = []
    if pieces:
        records.append(Record(main, path.stem, "\n".join(pieces), instant, clock, {
            **metadata, **timing, "segments": segments, **({"draft": True} if draft else {}),
        }))
    _mark_unsupported(records, 0, main, path.stem, metadata, list(dict.fromkeys(unsupported)))
    return records + failed_parts
