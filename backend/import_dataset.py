"""Inventory and audited omissions of the Elia exercise dataset."""

from collections.abc import Iterator
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from .app.import_documents import read_csv, read_html, read_notes, read_pdf
from .app.import_office import read_word, read_workbook
from .app.import_sources import Record, parse_source

DATASET_ID = "elia-exercise"
SCENARIOS = {
    "SYN-2027-S1": "SYN-2027-S1_Winter_storm_icing",
    "SYN-2027-S2": "SYN-2027-S2_Substation_fire_380kV",
    "SYN-2027-S3": "SYN-2027-S3_Cyber_and_sabotage",
}
DEFAULT_ROOT = Path(__file__).resolve().parents[1] / "data" / "1_dataset_for_teams"

# All three scenario READMEs identify the exports' local clocks as Brussels time.
LOCAL_ZONE = ZoneInfo("Europe/Brussels")
_CONVERSATIONAL = {
    ("teams", ".json"), ("whatsapp", ".txt"), ("jabber", ".txt"),
    ("email", ".eml"), ("calls", ".txt"), ("transcripts", ".txt"),
}
_DOCUMENTS = {
    ("logging", ".xlsx"): read_workbook,
    ("eecomm", ".pdf"): read_pdf,
    ("forms", ".docx"): read_word,
    ("press", ".docx"): read_word,
    ("press", ".html"): read_html,
    ("social", ".csv"): read_csv,
    ("notes", ".txt"): read_notes,
}
_COMMON_CHANNELS = {channel for channel, _ in _CONVERSATIONAL | _DOCUMENTS.keys()} - {"jabber"}
_SHARED_REFERENCES = {"circuits.csv", "stations.csv", "Belgium.geo.json", "Belgium_synthetic_named.geo.json"}
_EXCLUSIONS = {"readme.md", ".ds_store", "thumbs.db", "desktop.ini"}
Disposition = Literal["excluded", "reference", "unsupported"]


@dataclass(frozen=True)
class _Omission:
    digest: str
    locator: str
    kind: str
    reference: str
    evidence: str
    reason: str


# Pin the audit to the supplied artifact versions, not just filenames: a modified
# export may include a payload that the original did not.
_OMISSIONS = {
    Path(SCENARIOS["SYN-2027-S1"]) / "whatsapp/WhatsApp Chat - CC Sud terrain.txt": _Omission(
        "6b55762d920c76f6f027108401fc80b644c7fcabca3d0cf1db3f1d514ac08e26",
        "L6", "photo", "sectionneur_220_givre.jpg", "[photo: sectionneur_220_givre.jpg]", "not_in_export",
    ),
    Path(SCENARIOS["SYN-2027-S3"]) / "whatsapp/WhatsApp Chat - CC Sud terrain.txt": _Omission(
        "20a0ffc65c652a6d55302ca7456c580adecb7e42204ec4c2330e3d93434a3f49",
        "L10", "photo", "isolateurs_220_47.jpg", "[photo: isolateurs_220_47.jpg]", "not_in_export",
    ),
    Path(SCENARIOS["SYN-2027-S1"]) / "email/1658_EXERCISE_Notification_Elia_multiple_grid.eml": _Omission(
        "12e65107a9cb484e6ea82f283e81c4983521ef7cbc697b767d93b744ffb6d4be",
        "mime:1", "attachment", "Notification form attached.", "Notification form attached.", "not_in_message",
    ),
    Path(SCENARIOS["SYN-2027-S2"]) / "email/0932_EXERCISE_Press_release_09_30_restoration.eml": _Omission(
        "453705f7bf5a6b40250f637c29be67482cdec79143eeeff0323f320e095a409b",
        "mime:1", "inline_translation", "NL/FR", "NL/FR attached in mail body below", "not_in_message_body",
    ),
    Path(SCENARIOS["SYN-2027-S3"]) / "email/1145_EXERCISE_TLP_AMBER_Elia_incident_report_.eml": _Omission(
        "0c9d7a21ffde3707ca243b3ca796b74deb7e6fb5d4647bea18993c4925e6f956",
        "mime:1", "attachment", "IOCs attached (hashes, IPs, domains).", "IOCs attached (hashes, IPs, domains).",
        "not_in_message",
    ),
}


@dataclass(frozen=True)
class Source:
    path: Path
    channel: str
    disposition: Disposition | None = None


def _format(path: Path, channel: str) -> tuple[str, str]:
    return channel, path.suffix.lower()


def shared_source(parts: tuple[str, ...]) -> bool:
    return (len(parts) == 1 and parts[0].lower() in _EXCLUSIONS
            or len(parts) == 2 and parts[0] == "grid"
            and (parts[1] in _SHARED_REFERENCES or parts[1].lower() in _EXCLUSIONS))


def _source(path: Path, channel: str, *, scenario_root: bool = False) -> Source:
    if path.name.lower() in _EXCLUSIONS:
        return Source(path, channel, "excluded")
    if ((scenario_root and path.name == "roster_crisis_contacts.csv")
            or (channel == "grid" and path.name in _SHARED_REFERENCES)):
        return Source(path, channel, "reference")
    if _format(path, channel) in _CONVERSATIONAL or _format(path, channel) in _DOCUMENTS:
        return Source(path, channel)
    return Source(path, channel, "unsupported")


def sources(root: Path, scenario: str, *, include_shared: bool = False) -> Iterator[Source]:
    """Inventory each selected scenario file, and report missing source channels."""
    scenario_dir = root / SCENARIOS[scenario]
    required = _COMMON_CHANNELS | {"jabber"} if scenario == "SYN-2027-S3" else _COMMON_CHANNELS
    if scenario_dir.is_symlink():
        raise OSError("scenario root is a symbolic link")
    present = set()
    for path in sorted(scenario_dir.rglob("*")):
        if not (path.is_symlink() or path.is_file()):
            continue
        parts = path.relative_to(scenario_dir).parts
        channel = parts[0] if parts[0] in required else "dataset"
        # A document under an unknown directory is unsupported, not an
        # implicitly registered source. Still retain its actual path.
        source = _source(path, channel, scenario_root=len(parts) == 1)
        if source.disposition is None or len(parts) == 1:
            present.add(channel)
        yield source
    for channel in sorted(required - present):
        yield Source(scenario_dir / channel, channel)
    if include_shared and root.is_dir():
        grid = root / "grid"
        if grid.is_symlink():
            raise OSError("shared reference directory is a symbolic link")
        for path in sorted((*root.iterdir(), *grid.glob("*"))):
            parts = path.relative_to(root).parts
            if shared_source(parts) and (path.is_file() or path.is_symlink()):
                yield _source(path, "dataset" if len(parts) == 1 else "grid")


def parse_dataset_source(root: Path, path: Path, channel: str, raw: bytes) -> list[Record]:
    """Read an artifact and attach matching dataset audit evidence."""
    reader = _DOCUMENTS.get(_format(path, channel))
    records = reader(path, raw, LOCAL_ZONE) if reader else parse_source(path, channel, raw, local_zone=LOCAL_ZONE)
    omission = _OMISSIONS.get(path.relative_to(root))
    if omission and sha256(raw).hexdigest() == omission.digest:
        for record in records:
            if record.locator == omission.locator and omission.evidence in record.body:
                record.metadata["unavailable"] = [{
                    "kind": omission.kind,
                    "reference": omission.reference,
                    "evidence": omission.evidence,
                    "reason": omission.reason,
                }]
                break
    return records
