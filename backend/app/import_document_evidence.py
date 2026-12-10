"""Provider-neutral wire contract for a narrow evidence-only extraction."""

KINDS = ("communication", "occurrence", "relation", "work")
MODALITIES = ("observed", "asserted", "action_taken", "planned", "question", "forecast", "hearsay", "conditional", "denied")
NAMES = ("source_report", "proposed_communication", "work_update", "occurrence_report", "source_correction", "source_reference")
_REQUIRED = {"kind", "modality", "name", "line"}
_OPTIONAL = {"value_span", "context", "corrects", "origin"}


def schema() -> dict:
    def closed(properties, required):
        return {"type": "object", "properties": properties, "required": sorted(required), "additionalProperties": False}

    index = {"type": "integer", "minimum": 1}
    fields = {"kind": {"enum": list(KINDS)}, "modality": {"enum": list(MODALITIES)}, "name": {"enum": list(NAMES)},
              "line": index, "value_span": {"type": "array", "items": {"type": "integer", "minimum": 0},
                                             "minItems": 2, "maxItems": 2},
              "context": {"type": "array", "items": closed({"source": index, "line": index}, {"source", "line"})},
              "corrects": index, "origin": index}
    return closed({"candidates": {"type": "array", "items": closed(fields, _REQUIRED)}}, {"candidates"})


def validate_candidate(candidate) -> None:
    if not isinstance(candidate, dict):
        raise ValueError("unsupported document evidence fields")
    required = (_REQUIRED - {"line"} | {"span"}) if "span" in candidate else _REQUIRED
    if not required <= candidate.keys() <= required | _OPTIONAL:
        raise ValueError("unsupported document evidence fields")
    if candidate["kind"] not in KINDS or candidate["modality"] not in MODALITIES or candidate["name"] not in NAMES:
        raise ValueError("unsupported document evidence kind, modality or name")
    if "line" in candidate and (type(candidate["line"]) is not int or candidate["line"] < 1):
        raise ValueError("source line must be a positive integer")
    if "context" in candidate and (not isinstance(candidate["context"], list)
            or any(not isinstance(link, dict) or link.keys() != {"source", "line"}
                   for link in candidate["context"])):
        raise ValueError("document evidence context requires indexed source and line selectors")
    if any(type(candidate[key]) is not int or candidate[key] < 1 for key in ("corrects", "origin") if key in candidate):
        raise ValueError("document evidence links require a positive source index")
