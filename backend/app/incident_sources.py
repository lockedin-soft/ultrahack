"""Turn validated source interpretations into incident decisions."""

from dataclasses import dataclass
from datetime import UTC, datetime, time
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import re
from zoneinfo import ZoneInfo

import yaml

from .incident_flow import Evidence, Report
from .import_interpretation import References, WorkbookStatusScope, _assertion_clauses, _NEGATION

_ASSETS = {"circuit", "station"}
_FACTUAL = {"observed", "asserted", "action_taken"}
_RECOVERED_TRIP = re.compile(
    r"\b(?:réenclench(?:é|ement)\s+ok|successfully\s+reclosed|reclosed\s+successfully|"
    r"herinschakeling\s+(?:geslaagd|gelukt|ok))\b", re.I,
)
_CAPABILITY_LOSS = re.compile(
    r"\b(?:pas de man[œo]euvre possible à distance|man[œo]euvre à distance impossible|"
    r"remote switching (?:is )?(?:unavailable|impossible)|bediening op afstand (?:is )?onmogelijk)\b",
    re.I,
)
_SWITCHING_AVAILABLE = re.compile(
    r"\b(?:man[œo]euvres?(?: à distance)? (?:de nouveau )?possibles?|"
    r"(?:remote )?switching (?:is )?(?:now )?(?:available|possible again|restored)|"
    r"bediening op afstand (?:is )?(?:weer )?mogelijk)\b", re.I,
)
_REPORTED_LOSS = re.compile(
    r"\b(?:déclench(?:é|ée|és|ées)|mislukte\s+(?:wi|herinschakeling)|spanningsloos|"
    r"hors service|buiten dienst|uitgevallen|out of service|tripped|failed reclos(?:e|ure))\b",
    re.I,
)
_CASE_CLOSED = re.compile(
    r"\b(?:incident|case|dossier)\s+(?:(?:is|was|est|werd)\s+)?"
    r"(?:closed|solved|resolved|clos|clôturé|résolu|gesloten|opgelost)\b", re.I,
)
_POWER_RESTORED = (r"(?:restored|regained power|returned to service|back in service|re[- ]?energi[sz]ed|"
                   r"remis(?:e|es)? en service|terug in dienst|(?:weer |terug )?onder spanning)")
_STATION_OUT = r"(?:lost power|without power|out of service|spanningsloos|hors tension|sans courant)"
_EARTHED_AT_BOTH_ENDS = (r"(?:geaard aan beide (?:kanten|uiteinden)|(?:earthed|grounded) (?:at )?both ends|"
                        r"mis(?:e)? à la terre aux deux extrémités)")
_CLOCK = re.compile(r"(?:[01]?\d|2[0-3])[:hu][0-5]\d(?::[0-5]\d)?", re.I)
ACTION_SCOPES = ("incident_action", "crisis_action", "unassigned_action")
_ACTION_STATUSES = {
    "open": "open", "en cours": "in_progress", "ongoing": "in_progress",
    "prepared": "prepared", "closed": "completed",
}


def _workbook_impact(description: str) -> str | None:
    for _, clause in _assertion_clauses(description, {"start": 0, "end": len(description)}):
        if _CAPABILITY_LOSS.search(clause):
            return "restriction"
        if _REPORTED_LOSS.search(clause) and not _NEGATION.search(clause):
            return "operational_impact"
    return None


@lru_cache(maxsize=1)
def _policies() -> dict:
    return yaml.safe_load(Path(__file__).with_name("incident_policies.yaml").read_text())


@dataclass(frozen=True)
class WorkbookEntry:
    at: datetime
    cell: str
    status: str
    description: str
    action: str
    reference: str
    closure: bool


@dataclass(frozen=True)
class WorkbookAction:
    recorded_at: datetime
    title: str
    owner: str | None
    status_text: str
    status: str | None
    status_at: datetime | None
    sheet: str | None


class IncidentSources:
    def __init__(self, scenario_id: str, references: References, legacy: dict):
        self.references = references
        self.policy = _policies().get(scenario_id, {})
        self.scenario_id = scenario_id
        self.legacy = {f"contact:{address}" for address in legacy}

    def _areas(self, subject: str) -> set[str]:
        entry = self.references.attributes.get(subject, {})
        if subject.startswith("circuit:"):
            return {
                area for endpoint in (entry.get("from_station_id"), entry.get("to_station_id"))
                if (area := self.references.attributes.get(endpoint, {}).get("region"))
            }
        return {entry["region"]} if entry.get("region") else set()

    def authorize(self, report: Report) -> bool:
        return self.authorize_assets(report.actor, report.subjects)

    def authorize_assets(self, actor: str, subjects: tuple[str, ...]) -> bool:
        if actor.startswith("workbook:"):
            cell = actor.removeprefix("workbook:")
            areas = self.policy.get("workbook", {}).get("cells", {}).get(cell)
            if areas is None:
                return False
        else:
            role = self.references.roster_role(self.scenario_id, actor)
            if role in self.policy.get("global_roles", ()):
                return True
            areas = self.policy.get("regional_roles", {}).get(role)
            if areas is None:
                return actor in self.legacy
        # A corridor can span both operational areas. A regional lead must
        # cover at least one endpoint of every affected asset.
        return not areas or all(self._areas(subject).intersection(areas) for subject in subjects)

    def _workbook_cells(self, row) -> dict[str, str] | None:
        workbook = self.policy.get("workbook", {})
        meta = row["metadata"]
        if (row["channel"] != "logging" or row["path"] != workbook.get("path")
                or row["sha256"] != workbook.get("sha256") or meta.get("source_kind") != "workbook"
                or meta.get("sheet_state") != "visible" or meta.get("row_hidden") or meta.get("parse_error")
                or meta.get("formulas")):
            return None
        return {
            cell["locator"].rsplit("!", 1)[-1].rstrip("0123456789"): row["body"][cell["start"]:cell["end"]].strip()
            for cell in meta.get("segments", ())
        }

    def _workbook_time(self, clock: str) -> datetime | None:
        if not _CLOCK.fullmatch(clock):
            return None
        workbook = self.policy["workbook"]
        hour, rest = clock.lower().replace("h", ":").replace("u", ":").split(":", 1)
        local = time.fromisoformat(f"{hour.zfill(2)}:{rest}")
        point = datetime.combine(workbook["exercise_date"], local, ZoneInfo(workbook["timezone"]))
        if point.utcoffset() != point.replace(fold=1).utcoffset():
            return None
        return point.astimezone(UTC)

    def _action_sheet(self, row) -> bool:
        sheet = self.policy.get("workbook", {}).get("actions_sheet")
        return bool(sheet and row["metadata"].get("sheet") == sheet)

    def workbook_action(self, row) -> WorkbookAction | None:
        if not self._action_sheet(row) or not (cells := self._workbook_cells(row)):
            return None
        point = self._workbook_time(cells.get("A", ""))
        if point is None or not (title := cells.get("B")):
            return None
        status_text = cells.get("C", "")
        status_code, _, clock = status_text.casefold().partition(" ")
        status = _ACTION_STATUSES.get(status_text.casefold())
        status_at = self._workbook_time(clock.strip()) if status_code == "closed" else None
        return WorkbookAction(point, title, cells.get("D") or None, status_text,
                              "completed" if status_at else status, status_at, cells.get("E") or None)

    def workbook_entry(self, row) -> WorkbookEntry | None:
        if self._action_sheet(row) or not (cells := self._workbook_cells(row)):
            return None
        cell = cells.get("B", "")
        workbook = self.policy["workbook"]
        point = self._workbook_time(row["source_time_text"] or "")
        if cell not in workbook["cells"] or point is None:
            return None
        status = cells.get("C", "").casefold()
        description = cells.get("D", "")
        action = cells.get("E", "")
        reference = f"workbook:{row['path']}:{row['metadata']['sheet']}"
        closure = status == "closed" and action.casefold() in workbook["closure_markers"]
        return WorkbookEntry(point, cell, status, description, action, reference, closure)

    def _assets(self, phrase: str, *, prefer_circuits=False, circuit_groups=False) -> set[str]:
        matches = self.references.prompt_refs([phrase])
        unique = set()
        for alias, ids in matches.items():
            if len(ids) != 1:
                if circuit_groups and all(
                    kind == "circuit" and self.references.attributes[subject].get("circuit_group", "").casefold() == alias
                    for subject, kind in ids.items()
                ):
                    unique.update(ids)
                continue
            subject, kind = next(iter(ids.items()))
            display_name = self.references.attributes.get(subject, {}).get("display_name", "")
            if kind == "circuit" or (kind == "station" and alias == display_name.casefold()):
                unique.add(subject)
        circuits = {asset for asset in unique if asset.startswith("circuit:")}
        return circuits if prefer_circuits and circuits else unique

    def action_assets(self, title: str) -> set[str]:
        return self._assets(title, prefer_circuits=True, circuit_groups=True)

    def _status_assets(self, body: str, citation: dict, status: str, *, kinds=_ASSETS) -> set[str]:
        assets = set()
        for offset, clause in _assertion_clauses(body, citation):
            if _NEGATION.search(clause):
                continue
            for alias, matches in self.references.prompt_refs([clause]).items():
                if len(matches) != 1:
                    continue
                asset, kind = next(iter(matches.items()))
                name = rf"(?<!\w){re.escape(alias)}(?!\w)"
                statement = (rf"{name}\s*[:–-]?\s*(?:(?:is|was|est|werd|staat|now)\s+)*{status}\b|"
                             rf"\b{status}\s+(?:at|to|à|in)\s+{name}")
                if kind in kinds and any(citation["start"] <= offset + match.start()
                                         and offset + match.end() <= citation["end"]
                                         for match in re.finditer(statement, clause, re.I)):
                    assets.add(asset)
        return assets

    def workbook_status_scope(self, row) -> WorkbookStatusScope | None:
        entry = self.workbook_entry(row)
        if not entry or not entry.description:
            return None
        sheet = row["metadata"]["sheet"]
        scope_text = entry.description if self._assets(entry.description) else sheet
        subjects = self._assets(scope_text, prefer_circuits=True)
        if len(subjects) != 1:
            return None
        asset, = subjects
        areas = self.policy["workbook"]["cells"][entry.cell]
        if areas and not self._areas(asset).intersection(areas):
            return None
        return self._description_scope(row, entry, asset, scope_text)

    def _description_scope(self, row, entry: WorkbookEntry, asset: str, scope_text: str,
                           column: str = "D") -> WorkbookStatusScope | None:
        aliases = self.references.prompt_refs([scope_text])
        subject = max((alias for alias, matches in aliases.items() if set(matches) == {asset}),
                      key=lambda alias: (len(alias), alias), default=None)
        description = next((segment for segment in row["metadata"]["segments"]
                            if re.fullmatch(rf"{column}\d+", segment["locator"].rsplit("!", 1)[-1])), None)
        if not subject or description is None:
            return None
        return WorkbookStatusScope(asset, subject, entry.at, description["start"], description["end"])

    def workbook_recovery_scopes(self, row, result: dict) -> list[WorkbookStatusScope]:
        entry = self.workbook_entry(row)
        if not entry or not (report := self._workbook_report(row, result, entry)):
            return []
        if not report.restores_supply or not self.authorize(report):
            return []
        return [scope for asset in report.subjects
                if (scope := self._description_scope(row, entry, asset, entry.description))]

    def workbook_earthing(self, row, entry: WorkbookEntry | None = None) -> WorkbookStatusScope | None:
        entry = entry or self.workbook_entry(row)
        if (not entry or entry.status not in {"open", "info"}
                or self._non_original(row, row["interpretation"] or {})):
            return None
        evidence = {"start": 0, "end": len(entry.description)}
        subjects = self._status_assets(entry.description, evidence, _EARTHED_AT_BOTH_ENDS, kinds={"circuit"})
        if len(subjects) != 1:
            return None
        asset, = subjects
        if self.authorize_assets(f"workbook:{entry.cell}", (asset,)):
            return self._description_scope(row, entry, asset, entry.description)
        return None

    def workbook_operating_states(self, row) -> list[tuple[WorkbookStatusScope, str]]:
        result = row["interpretation"] or {}
        if not (entry := self.workbook_entry(row)) or self._non_original(row, result):
            return []
        report = self._workbook_report(row, result, entry)
        if report is None:
            return self._workbook_circuit_outage(row, result, entry)
        if not self.authorize(report):
            return []
        if report.restores_supply:
            return [(scope, "in_service") for asset in report.subjects
                    if (scope := self._description_scope(row, entry, asset, entry.description))]
        if report.kind in {"restriction", "restriction_lifted"}:
            value = "restricted" if report.kind == "restriction" else "in_service"
            return [(scope, value) for asset in report.subjects
                    if (scope := self._description_scope(row, entry, asset, row["metadata"]["sheet"]))]
        if report.action != "impact":
            return []
        outages = []
        for asset in report.subjects:
            if asset in report.outage_stations:
                wording = ((entry.description, "D"), (entry.action, "E"))
                for passage, column in wording:
                    if asset in self._status_assets(passage, {"start": 0, "end": len(passage)}, _STATION_OUT,
                                                    kinds={"station"}):
                        if scope := self._description_scope(row, entry, asset, passage, column):
                            outages.append((scope, "out_of_service"))
                            break
            elif asset.startswith("circuit:"):
                if scope := self._description_scope(row, entry, asset, entry.description):
                    outages.append((scope, "out_of_service"))
        return outages

    def _workbook_circuit_outage(self, row, result: dict, entry: WorkbookEntry) -> list[tuple[WorkbookStatusScope, str]]:
        # An authorized workbook observation can establish the asset state
        # before the replay has an accepted occurrence to open the incident.
        if (entry.status != "open" or result.get("kind") != "property"
                or result.get("name") != "operating_status" or result.get("value") != "out_of_service"
                or result.get("modality") not in _FACTUAL or _RECOVERED_TRIP.search(entry.description)):
            return []
        named = self._assets(result.get("subject") or "", prefer_circuits=True)
        loss_clauses = _assertion_clauses(entry.description, {"start": 0, "end": len(entry.description)})
        affected = {asset for _, clause in loss_clauses if _workbook_impact(clause) == "operational_impact"
                    for asset in self._assets(clause, prefer_circuits=True) if asset.startswith("circuit:")}
        subjects = tuple(sorted(named.intersection(affected)))
        if not subjects or not self.authorize_assets(f"workbook:{entry.cell}", subjects):
            return []
        return [(scope, "out_of_service") for asset in subjects
                if (scope := self._description_scope(row, entry, asset, entry.description))]

    def _subjects(self, result: dict, row, entry: WorkbookEntry | None) -> tuple[str, ...]:
        grounded = result.get("resolved_subject_id")
        subjects = {grounded} if result.get("resolved_subject_type") in _ASSETS and grounded else set()
        # A compound circuit subject can include several named circuits.
        # Bare place names in a longer phrase do not establish affected stations.
        subjects.update(self._assets(result.get("subject") or "", prefer_circuits=True))
        if entry:
            subjects.update(self._assets(entry.description, prefer_circuits=True))
            if not subjects:
                subjects.update(self._assets(row["metadata"]["sheet"]))
        return tuple(sorted(subjects))

    def _non_original(self, row, result: dict) -> bool:
        meta = row["metadata"]
        return (row["channel"] == "eecomm" or self._action_sheet(row) or bool(meta.get("snapshot") or meta.get("draft"))
                or result.get("origin", {}).get("type") in {"copy_of", "snapshot_entry"}
                or result.get("grouping", {}).get("reason") == "non_original_report")

    def report(self, row) -> Report | None:
        result = row["interpretation"] or {}
        if self._non_original(row, result):
            return None
        entry = self.workbook_entry(row)
        if entry:
            return self._workbook_report(row, result, entry)
        return self._interpreted_report(row, result)

    def _workbook_report(self, row, result: dict, entry: WorkbookEntry) -> Report | None:
        impact = _workbook_impact(entry.description) or _workbook_impact(entry.action)
        scope = {"start": 0, "end": len(entry.description)}
        outage_stations = set()
        if entry.status == "open":
            for text in (entry.description, entry.action):
                outage_stations.update(self._status_assets(text, {"start": 0, "end": len(text)}, _STATION_OUT, kinds={"station"}))
        restored = set()
        if (result.get("kind") == "occurrence" and result.get("modality") in _FACTUAL and result.get("groupable")
                and (result.get("name") == "service_restoration" or result.get("occurrence_state") == "closed")):
            restored = self._status_assets(entry.description, scope, _POWER_RESTORED)
        switching = None
        if entry.status in {"open", "info"} and any(
                _SWITCHING_AVAILABLE.search(clause) and not _NEGATION.search(clause)
                for _, clause in _assertion_clauses(entry.description, scope)):
            switching = self.workbook_status_scope(row)
        earthing = self.workbook_earthing(row, entry)
        if entry.closure:
            action, kind = "close", "incident_closure"
        elif restored:
            action, kind = "update", "service_restoration"
        elif switching and switching.asset_id.startswith("station:"):
            restored = {switching.asset_id}
            action, kind = "update", "restriction_lifted"
        elif earthing:
            restored = {earthing.asset_id}
            action, kind = "update", "earthed_at_both_ends"
        elif (entry.status == "open" and impact and not _RECOVERED_TRIP.search(entry.description)
              and (result.get("kind") == "occurrence" and result.get("name") != "service_restoration"
                   and result.get("modality") in _FACTUAL
                   and (result.get("occurrence_state") in {"open", "active", "reopened"}
                        or (result.get("occurrence_state") is None
                            and result.get("resolved_subject_id") in outage_stations))
                   and (result.get("groupable") or outage_stations)
                   or result.get("kind") == "equipment" and result.get("name") == "equipment_restricted"
                   and impact == "restriction")):
            action, kind = "impact", impact
        else:
            return None
        subjects = restored if action == "update" else set(self._subjects(result if action == "impact" else {}, row, entry))
        identity = f"{row['record_id']}\0workbook\0{action}\0{kind}"
        return Report(
            id=sha256(identity.encode()).hexdigest(), available_at=entry.at, occurred_at=entry.at,
            actor=f"workbook:{entry.cell}", action=action, kind=kind,
            subjects=tuple(sorted(subjects | outage_stations)),
            evidence=Evidence(row["path"], row["locator"], row["body"], row["record_id"]),
            reference=entry.reference, restores_supply=kind == "service_restoration", outage_stations=tuple(sorted(outage_stations)),
        )

    def _interpreted_report(self, row, result: dict) -> Report | None:
        if not result.get("source_available_at"):
            return None
        quote = result["citation"]["quote"]
        kind = result["name"]
        state = result.get("occurrence_state")
        action = None
        operating_asset = None
        restored = set()
        if result["kind"] == "equipment" and kind == "equipment_restricted":
            if any(_CAPABILITY_LOSS.search(clause) for _, clause in _assertion_clauses(row["body"], result["citation"])):
                action, kind = "impact", "restriction"
        elif result["kind"] == "occurrence":
            if (state == "closed" or kind == "service_restoration") and result.get("groupable"):
                restored = self._status_assets(row["body"], result["citation"], _POWER_RESTORED)
            if kind == "service_restoration":
                action = "update" if restored else "unclear"
            elif state == "closed":
                if result.get("groupable"):
                    action = "close" if _CASE_CLOSED.search(quote) else "update"
                else:
                    action = "unclear"
            elif state in {"open", "active", "reopened"}:
                if _RECOVERED_TRIP.search(quote):
                    action = "observe"
                elif (result.get("modality") in _FACTUAL and not result.get("qualifier")
                      and any(_CAPABILITY_LOSS.search(clause)
                              for _, clause in _assertion_clauses(row["body"], result["citation"]))):
                    action, kind = "impact", "restriction"
                elif result.get("groupable"):
                    action, kind = "impact", "operational_impact"
                else:
                    action = "unclear"
            if action and action != "observe" and not result.get("event_at"):
                action = "unclear"
        elif result["kind"] == "property" and kind == "operating_status" and row["active_claim"]:
            operating_asset = result.get("resolved_subject_id")
            if not operating_asset:
                return None
            action = "update"
            if result.get("value") == "in_service":
                restored = {operating_asset}
        if action is None:
            return None
        attribution = result.get("attribution", {})
        author_ids = attribution.get("candidate_ids", [])
        actor = author_ids[0] if attribution.get("status") == "resolved" and len(author_ids) == 1 else ""
        cite = result["citation"]
        reference = result.get("occurrence_reference")
        outage_stations = self._status_assets(row["body"], cite, _STATION_OUT, kinds={"station"}) if action == "impact" else set()
        if operating_asset:
            subjects = {operating_asset}
        else:
            subjects = restored if action == "update" and restored else set(self._subjects(result, row, None))
        if action == "impact" and kind == "operational_impact":
            # A place mentioned as a direction or landmark does not establish a station outage.
            subjects = {asset for asset in subjects if asset.startswith("circuit:")}
            if not (subjects or outage_stations):
                action = "unclear"
        # Multiple circuit facts can cite the same sentence with different status values.
        identity_kind = f"{kind}:{result['value']}" if operating_asset else kind
        identity = f"{row['record_id']}\0{cite['start']}\0{cite['end']}\0{action}\0{identity_kind}\0{reference or ''}"
        return Report(
            id=sha256(identity.encode()).hexdigest(),
            available_at=datetime.fromisoformat(result["source_available_at"]),
            actor=actor, action=action, kind=kind, subjects=tuple(sorted(subjects | outage_stations)),
            evidence=Evidence(row["path"], cite["locator"], quote, row["record_id"]),
            occurred_at=datetime.fromisoformat(result["event_at"]) if result.get("event_at") else None,
            reference=reference.casefold() if reference else None,
            restores_supply=action == "update" and bool(restored), outage_stations=tuple(sorted(outage_stations)),
        )
