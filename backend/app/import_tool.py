"""Versioned proposal tool. Its arguments are data, never commands."""

from .import_document_evidence import KINDS, MODALITIES, schema

MODEL = "openai/gpt-5.4-mini"
PROVIDER = "azure"
PROFILE = "forced-evidence-v1"
TOOL = "propose_evidence"


def definition(properties: dict, evidence_only: bool) -> dict:
    parameters = schema()
    item = parameters["properties"]["candidates"]["items"]
    fields = item["properties"]
    if not evidence_only:
        names = {"type": "string", "enum": sorted(properties)}
        value = {"type": ["string", "number", "boolean"]}
        fields.update({
            "kind": {"enum": [*KINDS, "property"]}, "modality": {"enum": list(MODALITIES)},
            "name": {"type": "string"}, "subject": {"type": "string"}, "value": value,
            "qualifier": {"type": "string"}, "time_text": {"type": "string"},
            "work_reference": {"type": "string"}, "work_state": {"type": "string"},
            "occurrence_reference": {"type": "string"}, "occurrence_state": {"type": "string"},
            "observations": {"type": "array", "items": {
                "type": "object", "properties": {"name": names, "value": value},
                "required": ["name", "value"], "additionalProperties": False,
            }},
        })
        roles = ("actor", "assignee", "requester", "reporter", "resource", "recipient", "team")
        fields["participants"] = {"type": "object", "properties": {role: {"type": "string"} for role in roles},
                                  "additionalProperties": False}
        nonproperty = {**fields, "kind": {"enum": list(KINDS)}, "value": {"type": "string"}}
        property_fields = {key: fields[key] for key in (
            "modality", "line", "subject", "value", "qualifier", "time_text", "context", "corrects", "origin",
        )}
        property_fields.update(kind={"enum": ["property"]}, name=names)
        required = item["required"]
        parameters["properties"]["candidates"]["items"] = {"anyOf": [
            {**item, "properties": nonproperty},
            {**item, "properties": property_fields, "required": sorted([*required, "subject", "value"])},
        ]}
    return {"type": "function", "function": {"name": TOOL, "strict": True, "parameters": parameters,
            "description": "Propose source-backed evidence only. Use exact line IDs and omit unsupported fields. This tool cannot perform actions."}}


def validate_selectors(candidate) -> None:
    if not isinstance(candidate, dict) or type(candidate.get("line")) is not int or candidate["line"] < 1:
        raise ValueError("tool evidence requires a positive integer line selector")
    if "evidence" in candidate or any(key in candidate and type(candidate[key]) is not int for key in ("origin", "corrects")):
        raise ValueError("tool evidence requires indexed selectors, not literal citations")
    if "context" in candidate and (not isinstance(candidate["context"], list) or any(
        not isinstance(link, dict) or link.keys() != {"source", "line"} for link in candidate["context"]
    )):
        raise ValueError("tool context requires indexed source and line selectors")
