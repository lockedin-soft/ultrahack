"""People observations reference roster identities and registered grid locations."""

import re

PEOPLE_EVENT = "personnel_update"
_SELF_REPORT = re.compile(
    r"\b(?:I|je|ik)\b|\bj['’]|^\s*(?:arrived|left|arrivé(?:e)?|parti(?:e)?|aangekomen|vertrokken)\b", re.I,
)
PEOPLE_GUIDANCE = (
    "Check for personnel updates first. For each explicitly reported update at a named grid location, "
    "emit a candidate with kind personnel and name personnel_update. Set assignment to the exact clause "
    "that names the person's confirmed duty or incident role, or null if none is stated. "
    "Set on_site to true for confirmed presence or arrival, false for explicit departure or absence, "
    "or null if presence is unknown. A field sender's message such as 'Arrived at [site]' is a direct "
    "report of their own presence, even without an explicit pronoun. 'Our technician on site is [name]' "
    "supports both a named duty and on_site true in the same candidate. A person travelling, "
    "a request to dispatch someone, a question about "
    "their location, a recipient of an email, or a job title alone does not establish an assignment or presence. "
    "Use person for the exact name in the quote, or null only for an unambiguous self-report by the roster sender. "
    "An unnamed technician or other third person is not the sender. "
    "Use subject for the exact asset or site name anywhere in the current record, or the verified workbook scope. "
    "Copy the complete clause establishing the event as value. Cite the line containing that clause. "
    "Use observed or asserted. Leave time_text null unless the clause gives a separate event time."
)


def roster_person(references, scenario: str, attribution: dict, person, quote: str) -> str | None:
    if person is not None and (not isinstance(person, str) or not person.strip() or len(person) > 300):
        return None
    named = references.contacts.get((scenario, person.casefold()), set()) if person else set()
    if person and re.search(r"(?<!\w)" + re.escape(person) + r"(?!\w)", quote, re.I):
        return next(iter(named)) if len(named) == 1 else None
    authors = attribution["candidate_ids"]
    if len(authors) == 1 and _SELF_REPORT.search(quote) and (person is None or named == {authors[0]}):
        return authors[0]
    return None


def grid_target(references, alias: str) -> tuple[set[str], set[str]]:
    assets = {identifier for identifier, kind in references.aliases.get(alias.casefold(), {}).items()
              if kind in {"station", "circuit"}}
    if len(assets) == 1:
        return assets, set()
    if assets and all(asset.startswith("station:") for asset in assets):
        sites = {references.attributes[asset].get("site_id") for asset in assets}
        if len(sites) == 1 and None not in sites and "" not in sites:
            return set(), sites
    return set(), set()


def grid_targets(references, text: str) -> tuple[set[str], set[str]]:
    assets, sites = set(), set()
    for alias in references.prompt_refs([text]):
        matched_assets, matched_sites = grid_target(references, alias)
        assets.update(matched_assets)
        sites.update(matched_sites)
    return assets, sites
