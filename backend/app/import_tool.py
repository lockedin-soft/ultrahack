"""Versioned proposal tool. Its arguments are data, never commands."""

from .import_document_evidence import MODALITIES, schema
from .equipment_observations import EQUIPMENT_STATES
from .people_evidence import PEOPLE_EVENT

MODEL = "openai/gpt-5.4-mini"
FULL_MODEL = "openai/gpt-5.4"
PROVIDER = "azure"
PROFILE = "forced-evidence-v7"
TOOL = "propose_evidence"
DOCUMENT_TOOL = "propose_document_evidence"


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


def definition(properties: dict, evidence_only: bool, *, pending_resource=False, proposal_lines=(),
               other_lines=(), links=(), occurrence_refs=(), line_ids=None, spans=(), preparations=(),
               context_sources=(), action_scopes=(), equipment_status=False, personnel=False) -> dict:
    parameters = schema()
    item = parameters["properties"]["candidates"]["items"]
    fields = item["properties"]
    if context_sources:
        fields["context"]["items"]["properties"]["source"] = {"type": "integer", "enum": list(context_sources)}
    flat = {key: fields[key] for key in (*item["required"], "value")}
    required = item["required"]
    if pending_resource:
        flat.update(kind={"enum": ["work"]}, modality={"enum": ["planned"]}, name={"enum": ["work_update"]})
    document = {**item, "properties": flat}
    variants = [document]
    if action_scopes:
        variants = [{**item, "properties": {
            "kind": {"enum": ["work"]}, "modality": {"enum": ["asserted"]},
            "name": {"enum": list(action_scopes)}, "line": {"type": "integer", "enum": [1]},
        }}]
    elif evidence_only:
        if line_ids is not None:
            if line_ids:
                flat["line"] = {"type": "integer", "enum": list(line_ids)}
            else:
                variants = []
            for ids, mode in ((spans, flat["modality"]), (preparations, {"enum": ["planned"]})):
                if ids:
                    clause = {key: value for key, value in flat.items() if key != "line"}
                    clause.update(span={"type": "string", "enum": list(ids)}, modality=mode)
                    variants.append({**document, "properties": clause, "required": sorted(clause.keys() - {"value"})})
        variants += [{**form, "properties": {**form["properties"], "context": fields["context"], link: fields[link]},
                      "required": sorted([*form["required"], "context", link])}
                     for form in variants for link in links]
    else:
        names = {"type": "string", "enum": sorted(properties)}
        value = {"type": ["string", "number", "boolean"]}
        fields.update({
            "name": {"type": "string"}, "subject": {"type": "string"},
            "qualifier": {"type": "string", "description": "Verbatim uncertainty, condition or scope only. "
                          "A clock, route, method or equipment detail is not uncertainty. Use null for those."},
            "time_text": {"type": "string", "description": "Exact clock from this line for this event only; otherwise null."},
            "observations": {"type": "array", "items": {
                "type": "object", "properties": {"name": names, "value": value},
                "required": ["name", "value"], "additionalProperties": False,
            }},
        })
        roles = ("actor", "assignee", "requester", "reporter", "resource", "recipient", "team")
        fields["participants"] = {"type": "object", "properties": {role: {"type": "string"} for role in roles},
                                  "additionalProperties": False}
        held_back = {"observations", "participants"}
        common = {key: field for key, field in fields.items() if key not in held_back}
        if proposal_lines:
            common["line"] = {"type": "integer", "enum": list(other_lines)}
        property_fields = dict(common)
        property_fields.update(kind={"enum": ["property"]}, name=names, value=value)
        work_state = ("offered", "requested", "planned", "assigned", "started", "in_progress", "completed", "cancelled")
        occurrence_state = ("open", "active", "closed", "reopened")
        event_fields = {**common, "kind": {"enum": ["occurrence"]}, "observations": fields["observations"],
                        "occurrence_state": {"enum": list(occurrence_state)}}
        if occurrence_refs:
            event_fields["occurrence_reference"] = {"enum": list(occurrence_refs)}
        variants = [
            {**item, "properties": {**common, "kind": {"enum": ["communication", "relation"]}}},
            {**item, "properties": {**common, "kind": {"enum": ["work"]}, "participants": fields["participants"],
                                   "work_state": {"enum": list(work_state)}, "work_reference": {"type": "string"}}},
            {**item, "properties": event_fields},
            {**item, "properties": property_fields, "required": sorted([*required, "subject", "value"])},
        ]
        if equipment_status:
            variants.append({**item, "properties": {
                "kind": {"enum": ["equipment"]}, "name": {"enum": list(EQUIPMENT_STATES)},
                "modality": {"enum": ["observed", "asserted"]}, "line": common["line"],
                "subject": fields["subject"], "component": {"type": "string"}, "value": {"type": "string"},
                "time_text": fields["time_text"],
            }, "required": [*required, "subject", "component", "value"]})
        if personnel:
            variants.append({**item, "properties": {
                "kind": {"enum": ["personnel"]}, "name": {"enum": [PEOPLE_EVENT]},
                "modality": {"enum": ["observed", "asserted"]}, "line": common["line"],
                "subject": fields["subject"], "person": {"type": "string"}, "value": {"type": "string"},
                "time_text": fields["time_text"], "assignment": {"type": "string"}, "on_site": {"type": "boolean"},
            }, "required": [*required, "subject", "value"]})
        if proposal_lines:
            variants.insert(0, {**document, "properties": {"line": {"type": "integer", "enum": list(proposal_lines)},
                "kind": {"enum": ["communication"]}, "modality": {"enum": ["planned"]},
                "name": {"enum": ["proposed_communication"]}, "value": fields["value"]}})
    parameters["properties"]["candidates"]["items"] = variants[0] if len(variants) == 1 else {"anyOf": variants}
    _strict_parameters(parameters)
    return {"type": "function", "function": {"name": DOCUMENT_TOOL if evidence_only else TOOL, "strict": True,
            "parameters": parameters, "description": "Propose evidence from exact source line IDs."}}


def remove_omitted_slots(candidate, evidence_only):
    if not isinstance(candidate, dict):
        return candidate
    optional = {"value", "context", "corrects", "origin"}
    if not evidence_only:
        optional.update({"subject", "qualifier", "time_text", "participants", "observations",
                         "work_reference", "work_state", "occurrence_reference", "occurrence_state"})
    if candidate.get("kind") == "property":
        optional.difference_update({"subject", "value"})
    fields = {key: value for key, value in candidate.items() if value is not None or key not in optional}
    if isinstance(participants := fields.get("participants"), dict):
        fields["participants"] = {role: mention for role, mention in participants.items() if mention is not None}
    return fields


def validate_selectors(candidate) -> None:
    if not isinstance(candidate, dict) or ("span" not in candidate
            and (type(candidate.get("line")) is not int or candidate["line"] < 1)):
        raise ValueError("tool evidence requires a positive integer line selector or PDF clause")
    if "evidence" in candidate or any(key in candidate and type(candidate[key]) is not int for key in ("origin", "corrects")):
        raise ValueError("tool evidence requires indexed selectors, not literal citations")
    if "context" in candidate and (not isinstance(candidate["context"], list) or any(
        not isinstance(link, dict) or link.keys() != {"source", "line"} for link in candidate["context"]
    )):
        raise ValueError("tool context requires indexed source and line selectors")
