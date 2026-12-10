"""Materialize incident topic decisions after the conversational import."""

import argparse
import json
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation

from .app.claims import parse_time
from .app.import_model import OpenRouter
from .app.incident_topic_projection import S1, project_topics
from .app.main import database


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=[S1], default=S1)
    parser.add_argument("--projection", required=True, help="Projection returned by the source import")
    parser.add_argument("--known-at", help="Latest import time to include, in ISO 8601 format")
    parser.add_argument("--budget-usd", required=True, help="Maximum model charge for this run")
    args = parser.parse_args()
    try:
        known_at = parse_time(args.known_at, "known_at") if args.known_at else datetime.now(UTC)
        result = project_topics(database(), args.scenario, args.projection, OpenRouter.from_env(),
                                Decimal(args.budget_usd), known_at)
    except (ValueError, InvalidOperation) as exc:
        parser.exit(1, f"{exc}\n")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
