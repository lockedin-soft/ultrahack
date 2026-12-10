"""Vocabulary for reported equipment conditions on a registered grid asset."""

import re

EQUIPMENT_STATES = {
    "equipment_restricted": ("atRisk", "Restricted"),
    "equipment_out_of_service": ("out", "Out of service"),
    "equipment_ready": ("underControl", "Ready"),
    "equipment_in_service": ("normal", "In service"),
}

# Terms identify grid components. The model still reads and classifies their conditions.
COMPONENTS = {
    "disconnector": r"disconnectors?|isolators?|sectionneurs?|scheiders?",
    "breaker": r"circuit breakers?|breakers?|disjoncteurs?|vermogensschakelaars?",
    "busbar": r"busbars?|bus bars?|jeux? de barres?|jdb|rails?",
    "transformer": r"transformers?|transformateurs?|transformator(?:en)?|trafo(?:s|'s)?",
    "coupler": r"couplers?|couplages?|koppelingen?",
    "switchgear": r"switchgear|switches|switch|appareillage|schakelaars?",
    "conductor": r"conductors?|conducteurs?|geleiders?",
    "insulator": r"insulators?|isolateurs?|isolatoren?",
    "tower": r"towers?|pylônes?|masten?",
    "cable": r"cables?|câbles?|kabels?",
}
_COMPONENT = re.compile(
    r"(?<!\w)(?:" + "|".join(f"(?P<{kind}>{terms})" for kind, terms in COMPONENTS.items()) + r")(?!\w)",
    re.I,
)


def equipment_mentions(text: str) -> dict[str, str]:
    return {match.group(): match.lastgroup for match in _COMPONENT.finditer(text)}


EQUIPMENT_GUIDANCE = (
    "\nFirst check each grid component listed in equipment_mentions for an explicitly reported current condition. "
    "For each supported condition emit a candidate with kind equipment and "
    "name equipment_restricted, equipment_out_of_service, equipment_ready, or equipment_in_service. "
    "Use equipment_restricted for impeded use such as frozen switchgear and equipment_ready when "
    "the equipment is usable again but service or energization is not confirmed. "
    "Use observed or asserted, the exact asset alias as subject, and copy the component's words as component. "
    "For value copy one exact passage containing the component AND its condition, including accents. "
    "Cite the line where the condition is reported. Also emit a separate occurrence for a confirmed "
    "operating restriction or supply interruption, using the normal incident guidance. "
    "For this equipment candidate in a verified workbook row, use the subject in workbook_asset_scope "
    "and the authored description. Use the usual subject rules for work and communication. "
    "Leave time_text null unless the report explicitly gives a separate event time. Skip forecasts, "
    "requests, work progress, portable response equipment, and ambiguous equipment or location."
)
