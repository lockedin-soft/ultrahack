"""Versioned proposal tool. Its arguments are data, never commands."""

from .import_document_evidence import KINDS, MODALITIES, schema

MODEL = "openai/gpt-5.4-mini"
PROVIDER = "azure"
PROFILE = "forced-evidence-v2"
TOOL = "propose_evidence"


def _strict_parameters(node: dict) -> None:
    """Azure requires every declared object key; null represents an omitted slot."""
    for constraint in ("minimum", "minItems", "maxItems"):
        node.pop(constraint, None)  # Selector bounds are checked against the actual source on the server.
    if "properties" in node:
        required = set(node.get("required", ()))
        for key, field in node["properties"].items():
            _strict_parameters(field)
            if key not in required:
                node["properties"][key] = {"anyOf": [field, {"type": "null"}]}
        node["required"] = list(node["properties"])
    if "items" in node:
        _strict_parameters(node["items"])
    for variant in node.get("anyOf", ()):
        _strict_parameters(variant)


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
    _strict_parameters(parameters)
    return {"type": "function", "function": {"name": TOOL, "strict": True, "parameters": parameters,
            "description": "Propose evidence from exact line IDs. Use null for unsupported optional fields."}}


def remove_omitted_slots(candidate, evidence_only):
    if not isinstance(candidate, dict):
        return candidate
    optional = {"value_span", "context", "corrects", "origin"}
    if not evidence_only:
        optional.update({"subject", "qualifier", "time_text", "value", "participants", "observations",
                         "work_reference", "work_state", "occurrence_reference", "occurrence_state"})
    if candidate.get("kind") == "property":
        optional.difference_update({"subject", "value"})
    fields = {key: value for key, value in candidate.items() if value is not None or key not in optional}
    if isinstance(participants := fields.get("participants"), dict):
        fields["participants"] = {role: mention for role, mention in participants.items() if mention is not None}
    return fields


def validate_selectors(candidate) -> None:
    if not isinstance(candidate, dict) or type(candidate.get("line")) is not int or candidate["line"] < 1:
        raise ValueError("tool evidence requires a positive integer line selector")
    if "evidence" in candidate or any(key in candidate and type(candidate[key]) is not int for key in ("origin", "corrects")):
        raise ValueError("tool evidence requires indexed selectors, not literal citations")
    if "context" in candidate and (not isinstance(candidate["context"], list) or any(
        not isinstance(link, dict) or link.keys() != {"source", "line"} for link in candidate["context"]
    )):
        raise ValueError("tool context requires indexed source and line selectors")
