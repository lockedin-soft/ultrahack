"""Load shared references for the synthetic grid exercise."""

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import defaultdict
from collections.abc import Iterator
from hashlib import sha256
from io import StringIO
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from .app.claims import add_reference_records, load_configuration
from .app.main import database
from .import_dataset import DEFAULT_ROOT, SCENARIOS, load_manifest


_DATA_DIR = Path(__file__).resolve().parents[1] / "data"
_DEFAULT_PROFILE = _DATA_DIR / "ontology" / "grid-v1.yaml"
_DEFAULT_DATASET = DEFAULT_ROOT
_REFERENCE_MANIFEST = _DATA_DIR / "ontology" / "elia-reference-manifest.json"
_STATIONS = "grid/stations.csv"
_CIRCUITS = "grid/circuits.csv"
_ROSTERS = {scenario_id: f"{folder}/roster_crisis_contacts.csv" for scenario_id, folder in SCENARIOS.items()}


def _reference_inputs(dataset: Path) -> dict[str, bytes]:
    manifest = load_manifest(_REFERENCE_MANIFEST)
    expected = {_STATIONS, _CIRCUITS, *_ROSTERS.values()}
    if manifest.digests.keys() != expected:
        raise ValueError("Reference manifest does not match the registered station, circuit and roster files.")
    inputs = {}
    for path in sorted(expected):
        raw = (dataset / path).read_bytes()
        if sha256(raw).hexdigest() != manifest.digests[path]:
            raise ValueError(f"reference digest mismatch: {path}")
        inputs[path] = raw
    return inputs


def _rows(raw: bytes) -> Iterator[dict[str, str]]:
    with StringIO(raw.decode("utf-8-sig"), newline="") as handle:
        yield from csv.DictReader(handle)


def _aliases(*values: str) -> list[str]:
    return list(dict.fromkeys(value for value in values if value))


def _grid_records(inputs: dict[str, bytes]) -> Iterator[dict[str, Any]]:
    for row in _rows(inputs[_STATIONS]):
        yield {
            **row,
            "id": f"station:{row['geo_node_id']}",
            "type": "station",
            "aliases": _aliases(row["display_name"], row["station"], row["site_id"], row["osm_name"]),
        }
    for row in _rows(inputs[_CIRCUITS]):
        yield {
            **row,
            "id": f"circuit:{row['branch_uid']}",
            "type": "circuit",
            "aliases": _aliases(row["circuit_id"], row["circuit_group"]),
            "from_station_id": f"station:{row['from_node']}",
            "to_station_id": f"station:{row['to_node']}",
        }


def _roster_records(inputs: dict[str, bytes]) -> Iterator[dict[str, Any]]:
    organisations: dict[str, str] = {}
    contacts: dict[str, dict[str, dict[str, str]]] = defaultdict(dict)
    for scenario_id, path in _ROSTERS.items():
        for row in _rows(inputs[path]):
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


def _dashboard_scope_records(config: dict) -> Iterator[dict[str, Any]]:
    things = config["things"]
    if "crisis" in things:
        for scenario in SCENARIOS:
            yield {"id": f"crisis:{scenario}", "type": "crisis", "scenario_id": scenario}
    for scenario, areas in things.get("service_area", {}).get("references", {}).items():
        for area, aliases in areas.items():
            yield {"id": f"service_area:{scenario}:{area}", "type": "service_area", "scenario_id": scenario,
                   "label": aliases[0], "aliases": aliases}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", type=Path, default=_DEFAULT_PROFILE, help="versioned ontology YAML (default: grid-v1)")
    args = parser.parse_args()

    try:
        profile = args.profile.read_text(encoding="utf-8")
        inputs = _reference_inputs(_DEFAULT_DATASET)
        engine = database()
        config = load_configuration(engine, profile)
        version = config["config_version"]
        records = [*_grid_records(inputs), *_roster_records(inputs), *_dashboard_scope_records(config["configuration"])]
        references = add_reference_records(engine, {"config_version": version, "records": records})
    except HTTPException as exc:
        parser.exit(1, f"{parser.prog}: {exc.detail}\n")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{parser.prog}: {exc}\n")

    print(json.dumps({"config_version": version, "projection_id": config["projection_id"], "loaded": references["loaded"]}))


if __name__ == "__main__":
    main()
