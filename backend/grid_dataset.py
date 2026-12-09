"""Load shared references for the synthetic grid exercise."""

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import defaultdict
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from .app.claims import add_reference_records, load_configuration
from .app.main import database


_DATA_DIR = Path(__file__).resolve().parents[1] / "data"
_DEFAULT_PROFILE = _DATA_DIR / "ontology" / "grid-v1.yaml"
_DEFAULT_DATASET = _DATA_DIR / "1_dataset_for_teams"


def _rows(path: Path) -> Iterator[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def _aliases(*values: str) -> list[str]:
    return list(dict.fromkeys(value for value in values if value))


def _grid_records(dataset: Path) -> Iterator[dict[str, Any]]:
    for row in _rows(dataset / "grid" / "stations.csv"):
        yield {
            **row,
            "id": f"station:{row['geo_node_id']}",
            "type": "station",
            "aliases": _aliases(row["display_name"], row["station"], row["site_id"], row["osm_name"]),
        }
    for row in _rows(dataset / "grid" / "circuits.csv"):
        yield {
            **row,
            "id": f"circuit:{row['branch_uid']}",
            "type": "circuit",
            "aliases": _aliases(row["circuit_id"], row["circuit_group"]),
            "from_station_id": f"station:{row['from_node']}",
            "to_station_id": f"station:{row['to_node']}",
        }


def _roster_records(dataset: Path) -> Iterator[dict[str, Any]]:
    organisations: dict[str, str] = {}
    contacts: dict[str, dict[str, dict[str, str]]] = defaultdict(dict)
    for path in sorted(dataset.glob("SYN-*/roster_crisis_contacts.csv")):
        scenario_id = path.parent.name.partition("_")[0]
        for row in _rows(path):
            organisation = row["organisation"]
            if organisation not in organisations:
                slug = re.sub(r"[^\w]+", "-", organisation.casefold()).strip("-")
                organisation_id = f"organisation:{slug}"
                organisations[organisation] = organisation_id
                yield {"id": organisation_id, "type": "organisation", "name": organisation, "aliases": [organisation]}
            row["organisation_id"] = organisations[organisation]
            contacts[row["email"]][scenario_id] = row

    for email, rosters in contacts.items():
        aliases = _aliases(*(row["name"] for row in rosters.values()), email)
        first = next(iter(rosters.values()))
        # Shared identities can have different directory details in each exercise.
        common = {field: value for field, value in first.items() if all(row[field] == value for row in rosters.values())}
        for row in rosters.values():
            for field in common:
                del row[field]
        yield {**common, "id": f"contact:{email}", "type": "contact", "aliases": aliases, "rosters": rosters}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", type=Path, default=_DEFAULT_PROFILE, help="versioned ontology YAML (default: grid-v1)")
    args = parser.parse_args()

    try:
        profile = args.profile.read_text(encoding="utf-8")
        records = [*_grid_records(_DEFAULT_DATASET), *_roster_records(_DEFAULT_DATASET)]
        engine = database()
        config = load_configuration(engine, profile)
        version = config["config_version"]
        references = add_reference_records(engine, {"config_version": version, "records": records})
    except HTTPException as exc:
        parser.exit(1, f"{parser.prog}: {exc.detail}\n")
    except OSError as exc:
        parser.exit(1, f"{parser.prog}: {exc}\n")

    print(json.dumps({"config_version": version, "projection_id": config["projection_id"], "loaded": references["loaded"]}))


if __name__ == "__main__":
    main()
