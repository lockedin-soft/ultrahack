"""Reversible clause slots for parentheticals split by PDF line wrapping."""

import re
from dataclasses import dataclass

_WRAPPED = re.compile(r"\([^()\n]*\n[^()\n]*\)")
_SENTENCE = re.compile(r"[.!?][ \t]+")
_PREPARED = re.compile(r"\bprepared\s*\(\s*not\s+activated\s*\)", re.IGNORECASE)


@dataclass(frozen=True)
class PdfSpan:
    start: int
    end: int
    first_line: int
    last_line: int
    preparation: bool = False


def pdf_spans(record) -> dict[str, PdfSpan]:
    if record.channel != "eecomm" or record.metadata.get("source_kind") != "eecomm_snapshot":
        return {}
    body = record.body
    result = {}
    until = 0
    for match in _WRAPPED.finditer(body):
        first = body.rfind("\n", 0, match.start()) + 1
        if first < until:
            continue
        last = body.find("\n", match.end())
        until = len(body) if last < 0 else last
        first_line = body.count("\n", 0, first) + 1
        opening = next((p.end() for p in reversed(list(_SENTENCE.finditer(body, first, match.start())))), first)
        suffix = match.end()
        while suffix < until and body[suffix] in ",; \t":
            suffix += 1
        for start, end, a, b in ((first, opening, first_line, first_line),
                                 (opening, match.end(), first_line, first_line + 1),
                                 (suffix, until, first_line + 1, first_line + 1)):
            while start < end and body[start].isspace():
                start += 1
            while start < end and body[end - 1].isspace():
                end -= 1
            if start < end:
                result[f"p{len(result) + 1}"] = PdfSpan(start, end, a, b, bool(_PREPARED.search(body, start, end)))
    return result
