"""Materialize incident topic decisions after the conversational import."""

import argparse
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation

from .app.claims import parse_time
from .app.import_model import TOPIC_TOOL, OpenRouter
from .app.incident_topic_projection import S1, project_topics
from .app.main import database


def _object(fields: dict) -> dict:
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


_STRING = {"type": "string"}
_NULLABLE = {"anyOf": [_STRING, {"type": "null"}]}
_TOOL = {
    "type": "function",
    "function": {
        "name": TOPIC_TOOL,
        "description": "Propose incident memberships and cite each passage verbatim.",
        "strict": True,
        "parameters": _object({"passages": {"type": "array", "items": _object({
            "quote": _STRING, "reason": _STRING,
            "incident_id": _NULLABLE, "topic_id": _NULLABLE, "title": _NULLABLE, "state_key": _NULLABLE,
            "references": {"type": "array", "items": _STRING},
            "clarifies": {"type": "array", "items": _object({"id": _STRING, "quote": _STRING})},
        })}}),
    },
}


@dataclass(frozen=True)
class TopicToolModel:
    endpoint: OpenRouter

    @property
    def version(self) -> str:
        return self.endpoint.version

    def estimate(self, messages: list[dict[str, str]]) -> Decimal:
        return self.endpoint.estimate(messages, tool=_TOOL)

    def complete(self, messages: list[dict[str, str]]) -> tuple[str, Decimal]:
        return self.endpoint.complete(messages, tool=_TOOL)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=[S1], default=S1)
    parser.add_argument("--projection", required=True, help="Projection returned by the source import")
    parser.add_argument("--known-at", help="Latest import time to include, in ISO 8601 format")
    parser.add_argument("--budget-usd", required=True, help="Maximum model charge for this run")
    parser.add_argument("--regenerate", action="store_true", help="Rebuild saved topics for this scenario and projection")
    args = parser.parse_args()
    try:
        known_at = parse_time(args.known_at, "known_at") if args.known_at else datetime.now(UTC)
        model = TopicToolModel(OpenRouter.from_env(forced_tool=True))
        result = project_topics(database(), args.scenario, args.projection, model,
                                Decimal(args.budget_usd), known_at, regenerate=args.regenerate)
    except (ValueError, InvalidOperation) as exc:
        parser.exit(1, f"{exc}\n")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
