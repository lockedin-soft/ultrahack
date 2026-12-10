"""Inventory and audited omissions of the Elia exercise dataset."""

from collections.abc import Iterator
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from zoneinfo import ZoneInfo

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
_FORMATS = {
    "teams": ".json",
    "whatsapp": ".txt",
    "jabber": ".txt",
    "email": ".eml",
    "calls": ".txt",
    "transcripts": ".txt",
}
_COMMON_CHANNELS = ("teams", "whatsapp", "email", "calls", "transcripts")
_REQUIRED_CHANNELS = {
    "SYN-2027-S1": _COMMON_CHANNELS,
    "SYN-2027-S2": _COMMON_CHANNELS,
    "SYN-2027-S3": (*_COMMON_CHANNELS, "jabber"),
}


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


def sources(root: Path, scenario: str) -> Iterator[tuple[Path, str]]:
    """List in-scope artifacts; an empty or missing channel yields its directory."""
    scenario_dir = root / SCENARIOS[scenario]
    for channel in _REQUIRED_CHANNELS[scenario]:
        directory = scenario_dir / channel
        paths = sorted(path for path in directory.glob(f"*{_FORMATS[channel]}") if path.is_file())
        if paths:
            for path in paths:
                yield path, channel
        else:
            yield directory, channel


def parse_dataset_source(root: Path, path: Path, channel: str, raw: bytes) -> list[Record]:
    """Read an artifact and attach matching dataset audit evidence."""
    records = parse_source(path, channel, raw, local_zone=LOCAL_ZONE)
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
