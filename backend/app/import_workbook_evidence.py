"""Conservative evidence fallback for authored workbook cells."""

import re

PENDING_RESOURCES_POLICY = "workbook-pending-resources-v1"

# Whole-cell status phrases, not inference from headers, row visibility, or a deadline.
# Limit the optional qualifier to a short resource description; no verb clauses.
_PENDING_RESOURCE = re.compile(
    r"(?:"
    r"(?:canons?|équipements?|matériel|ressources?|outils?|véhicules?|pièces|fournitures)"
    r"(?: (?:à|de|du|d['’]) ?(?:chaleur|chauffage|protection|secours|rechange|transport|levage))?"
    r" (?:toujours|encore) attendu(?:e?s?)"
    r"|(?:equipment|supplies|resources|spares|tools|vehicles) (?:still awaited|not yet received)"
    r"|(?:materieel|middelen|gereedschap|onderdelen|voertuigen) (?:nog verwacht|nog niet ontvangen)"
    r")[.!]?",
    re.IGNORECASE,
)


def is_workbook_row(record) -> bool:
    metadata = record.metadata
    return (record.channel == "logging" and metadata.get("source_kind") == "workbook"
            and type(metadata.get("row")) is int and metadata["row"] > 0)


def pending_resource_evidence(record) -> list[dict]:
    if not is_workbook_row(record):
        return []
    metadata = record.metadata
    formulas = metadata.get("formulas", {})
    if not isinstance(formulas, dict):
        return []
    return [
        {"kind": "communication", "modality": "asserted", "name": "work_update", "evidence": cell}
        for segment in metadata.get("segments", ())
        if segment["locator"] not in formulas
        and _PENDING_RESOURCE.fullmatch((cell := record.body[segment["start"]:segment["end"]]).strip())
    ]
