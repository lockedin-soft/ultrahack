"""Validate source-backed dashboard observations before they become facts."""

import re
from decimal import Decimal


FIGURE_GUIDANCE = {
    "customers_without_power": "Extract the count of customers or households currently without power. Use a named "
        "service area from the report or a cited earlier report from the same dispatcher. Preserve estimates. "
        "Use the crisis subject only for an explicitly country-wide total. Extract zero only for an explicit zero "
        "or a report confirming all affected customers in the named area were re-supplied.",
    "offshore_lost_mw": "Extract actual offshore production lost in MW. Distinguish loss from installed capacity, "
        "expected loss and resumed production. Use the corrected number in an explicit correction.",
    "imports_mw": "Extract the total actual import flow in MW. Offers, requests, border schedules and import "
        "capacity describe different quantities.",
    "load_shedding": "Extract the authorized decision: prepared, activated or released. A decision to prepare "
        "counts as prepared. A proposal to prepare or a denial of activation does not establish activation.",
}

_ESTIMATE = r"(?:[≈~]|\b(?:ca\.?|circa|approx\.?|approximately|about|environ|ongeveer))\s*"
_APPROXIMATE = re.compile(_ESTIMATE + "$", re.I)
_SPECULATIVE = re.compile(
    r"\?|\b(?:expected|forecast|possible|might|could|would|will|proposal|propose|unless|"
    r"estimated to|prévision|pourrait|prévu\w*|verwacht|mogelijk|zou|indien)\b", re.I,
)
_IMPORT_PROPOSAL = re.compile(
    r"\b(?:requests?|requested|offered?|capacity|additional|scheduled|propos\w*|demandé\w*|"
    r"capacité|bijkomend\w*|aangevraagd)\b", re.I,
)
_POWER = r"(?P<number>\d+(?:[.,]\d+)?)\s*(?P<unit>GW|MW)\b"
_OFFSHORE_LOSS = r"(?:offshore(?: wind)? (?:power |production )?loss|offshore (?:power )?lost|perte(?: de production)? offshore|offshoreverlies)"
_POWER_PATTERNS = {
    "offshore_lost_mw": (re.compile(rf"\b{_OFFSHORE_LOSS}\b\s*(?:is|was|est|was of)?\s*[:=–-]?\s*(?:{_ESTIMATE})?{_POWER}", re.I),
                         re.compile(rf"(?<!\w){_POWER}\s+(?:of\s+)?{_OFFSHORE_LOSS}\b", re.I)),
    "imports_mw": (re.compile(rf"\b(?:total )?(?:actual )?(?:imports?|invoer|importations?)\b\s*"
                              rf"(?:are|at|is|was|est à|bedraagt|now)?\s*[:=–-]?\s*(?:{_ESTIMATE})?{_POWER}", re.I),),
}
_CUSTOMER_COUNT = re.compile(
    r"(?<![\w.,])(?P<number>\d{1,3}(?:[.,\s]\d{3})+|\d+)\s+(?:affected\s+)?"
    r"(?:customers?|households?|clients?|klanten?|ménages?)\b", re.I,
)
_CUSTOMER_OUTAGE = re.compile(
    r"\b(?:without (?:power|electricity)|power outage|sans (?:courant|électricité)|zonder stroom|"
    r"zonder spanning|coupure|départs? MT perdus?)\b", re.I,
)
_CUSTOMERS_RESTORED = re.compile(
    r"\b(?:all (?:affected )?customers\b[^.!?]*?re[ -]?supplied|tous les clients\b[^.!?]*?réalimentés|"
    r"alle klanten\b[^.!?]*?(?:opnieuw aangesloten|terug onder spanning)|no (?:customers? without power|customer outages?)|"
    r"pas de coupure clients)\b", re.I,
)
_COUNTRY_TOTAL = re.compile(r"\b(?:nationwide|country-wide|across Belgium|Belgium-wide|national total|total national|landelijk)\b", re.I)
_SHEDDING = re.compile(r"\b(?:load[ -]shedding|délestage|afschakel\w*|tranches?\s+[\d]+)\b", re.I)
_STATE = {
    "prepared": re.compile(r"\b(?:prepared|préparé\w*|voorbereid)\b", re.I),
    "activated": re.compile(r"\b(?:activated|activé\w*|geactiveerd)\b", re.I),
    "released": re.compile(r"\b(?:released|levé\w*|vrijgegeven)\b", re.I),
}
_STATE_NEGATION = re.compile(r"\b(?:not|never|niet|pas|jamais|no longer)\s+(?:yet\s+|encore\s+|meer\s+)?$", re.I)
_PREPARE_DECISION = re.compile(r"\bdecision\b[^.!?]*\bprepare\b", re.I)


def figure_prompt(config: dict, scenario: str, references) -> tuple[dict, str]:
    properties = config["properties"]
    fields = [name for name in FIGURE_GUIDANCE if name in properties]
    if not fields:
        return {}, ""
    scopes = {identifier: attrs.get("label", identifier) for identifier, attrs in references.attributes.items()
              if attrs.get("scenario_id") == scenario and attrs.get("type") in {"crisis", "service_area"}}
    guidance = "\nFor dashboard fields emit kind=property, modality=asserted or observed and the configured field name. "
    guidance += "Use the scenario crisis subject from dashboard_scopes for unambiguous crisis-wide figures. "
    guidance += "Keep a region's count separate and cite its name verbatim in the current report or its cited context. "
    guidance += "Use an explicitly stated event time when present. Put only its clock in time_text. "
    guidance += "For an approximate count use a numeric value and preserve the original estimate wording in the source line."
    return scopes, guidance + "".join(f"\n{name}: {FIGURE_GUIDANCE[name]}" for name in fields)


def _areas(text: str, references) -> set[str]:
    return {identifier for matches in references.prompt_refs([text]).values()
            for identifier, kind in matches.items() if kind == "service_area"}


def figure_scope(name: str, record, line: str, citations: list, preceding: dict, config: dict, references) -> tuple[str | None, str | None]:
    crisis = f"crisis:{record.scenario}"
    area_ids = _areas(line, references)
    author = references.author(record)
    if author["status"] != "resolved":
        return None, None
    contact = references.attributes[author["candidate_ids"][0]]
    roster = contact.get("rosters", {}).get(record.scenario, {})
    team = roster.get("crisis_cell", contact.get("crisis_cell"))
    if name == "customers_without_power" and team in config["things"].get("service_area", {}).get("reporting_teams", ()):
        if not area_ids:
            for cite in citations:
                previous = preceding[cite["record_id"]]
                if references.author(previous)["candidate_ids"] == author["candidate_ids"]:
                    area_ids.update(_areas(cite["quote"], references))
        if len(area_ids) == 1:
            return next(iter(area_ids)), "service_area"
        return None, None
    allowed_teams = config["things"].get("crisis", {}).get("reporting_teams", ())
    if crisis not in references.attributes or team not in allowed_teams:
        return None, None
    if name == "customers_without_power" and (area_ids or not _COUNTRY_TOTAL.search(line)):
        return None, None
    return crisis, "crisis"


def _readings(name: str, line: str, quote: str):
    """Yield the literal and normalized value of each supported reading."""
    if _SPECULATIVE.search(line):
        return
    if name == "load_shedding":
        if not _SHEDDING.search(quote):
            return
        for state, pattern in _STATE.items():
            stated = any(not _STATE_NEGATION.search(quote[:match.start()]) for match in pattern.finditer(quote))
            if stated or (state == "prepared" and _PREPARE_DECISION.search(quote)):
                yield state, state, False
        return
    if name == "customers_without_power":
        if _CUSTOMERS_RESTORED.search(quote):
            yield 0, 0, False
        if not _CUSTOMER_OUTAGE.search(quote):
            return
        for match in _CUSTOMER_COUNT.finditer(quote):
            count = int(re.sub(r"\D", "", match["number"]))
            yield count, count, bool(_APPROXIMATE.search(quote[:match.start()]))
        return
    if name == "imports_mw" and _IMPORT_PROPOSAL.search(line):
        return
    for pattern in _POWER_PATTERNS[name]:
        for match in pattern.finditer(quote):
            number = Decimal(match["number"].replace(",", "."))
            mw = number * (1000 if match["unit"].casefold() == "gw" else 1)
            yield number, mw, bool(_APPROXIMATE.search(quote[:match.start("number")]))


def _fact_value(value):
    if isinstance(value, Decimal):
        return int(value) if value == int(value) else float(value)
    return value


def rejects_other_power(qualifier: str, value) -> bool:
    """A correction can reject a different reading without qualifying its own value."""
    alternate = re.fullmatch(rf"(?:not|pas|niet)\s+{_POWER}", qualifier.strip(), re.I)
    if alternate is None or type(value) not in {int, float}:
        return False
    amount = Decimal(alternate["number"].replace(",", "."))
    mw = amount * (1000 if alternate["unit"].casefold() == "gw" else 1)
    return mw != Decimal(str(value))


def figure_evidence(name: str, value, line: str, quote: str) -> tuple[bool, object, bool]:
    """Check the value against cited evidence and normalize a verbatim power unit."""
    if type(value) not in {int, float, str}:
        return False, value, False
    reported = Decimal(str(value)) if type(value) in {int, float} else value
    matches = {(normalized, approximate) for literal, normalized, approximate in _readings(name, line, quote)
               if reported == literal or reported == normalized}
    if len(matches) != 1:
        return False, value, False
    normalized, approximate = next(iter(matches))
    return True, _fact_value(normalized), approximate


def figure_hints(record, context: list, config: dict, references) -> list[dict]:
    """Offer authored lines and scope selectors to the extraction model."""
    fields = config["things"].get("crisis", {}).get("properties", ())
    fields = [name for name in fields if name in FIGURE_GUIDANCE]
    previous = {item.id: item for item in context}
    anchors = [({"source": offset, "line": line}, {"record_id": item.id, "quote": quote})
               for offset, item in enumerate(context, 1) for line, quote in enumerate(item.body.split("\n"), 1)
               if _areas(quote, references)]
    hints = []
    for line, quote in enumerate(record.body.split("\n"), 1):
        for name in fields:
            values = {value for _, value, _ in _readings(name, quote, quote)}
            if len(values) != 1:
                continue
            subject, _ = figure_scope(name, record, quote, [], previous, config, references)
            cited_context = []
            if not subject and name == "customers_without_power":
                subject, _ = figure_scope(name, record, quote, [citation for _, citation in anchors], previous, config, references)
                if subject:
                    cited_context = [selector for selector, citation in anchors
                                     if _areas(citation["quote"], references) == {subject}
                                     and references.author(previous[citation["record_id"]]) == references.author(record)][-1:]
            if subject:
                hints.append({"kind": "property", "name": name, "subject": subject, "value": _fact_value(next(iter(values))),
                              "line": line, "modality": "asserted", "context": cited_context})
    return hints
