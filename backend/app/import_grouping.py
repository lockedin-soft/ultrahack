"""Append-only import grouping; decisions and citations live on import candidates."""

import json
import re
from datetime import datetime
from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import text

POLICY_VERSION = "grouping-v3"
OCCURRENCE_STATES = {"open", "active", "closed", "reopened"}
_OPEN = {"open", "active", "reopened"}
_WORK_TERMINAL = {"completed", "cancelled"}


def evidence_only_source(record) -> bool:
    return bool(record.channel == "eecomm" or record.metadata.get("draft") or record.metadata.get("snapshot"))


def validate_grouping(config: dict) -> None:
    policies = config.get("occurrence_grouping", {})
    if not isinstance(policies, dict):
        raise HTTPException(422, "occurrence_grouping must map equipment occurrence types to policies")
    for name, rule in policies.items():
        if (not isinstance(name, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,199}", name)
                or not isinstance(rule, dict) or rule.keys() != {"asset_types", "window_seconds", "eligible_states"}):
            raise HTTPException(422, "equipment policies require asset_types, window_seconds and eligible_states")
        types, window, states = rule["asset_types"], rule["window_seconds"], rule["eligible_states"]
        if (not isinstance(types, list) or not types or any(
                not isinstance(kind, str) or kind == "contact" or kind not in config["things"] for kind in types)
                or type(window) is not int or window <= 0
                or not isinstance(states, list) or not states or any(
                    not isinstance(state, str) or state not in _OPEN for state in states)):
            raise HTTPException(422, "invalid equipment grouping asset types, window or eligible states")


def validate_origin_metadata(metadata: dict) -> None:
    if "report_origin" not in metadata:
        return
    origin = metadata["report_origin"]
    if not isinstance(origin, dict):
        raise ValueError("report_origin must be a mapping")
    match origin.get("type"):
        case "independent":
            keys = {"type", "evidence"}
        case "copy_of":
            keys = {"type", "record_id", "evidence"}
            if not isinstance(origin.get("record_id"), str) or not re.fullmatch(r"[a-f0-9]{64}", origin["record_id"]):
                raise ValueError("invalid copy target record ID")
        case "snapshot_entry":
            keys = {"type", "series", "entry", "revision", "evidence"}
        case _:
            raise ValueError("invalid report_origin type")
    if origin.keys() != keys or any(not isinstance(v, str) or not v.strip() for v in origin.values()):
        raise ValueError("report_origin requires nonempty source-backed fields")


_ORIGIN_RECORD = """
    SELECT id, path, locator, body, source_time FROM import_records
    WHERE dataset_id = :dataset AND scenario_id = :scenario AND id <> :record
    AND source_time <= :available AND NOT (metadata ? 'time_uncertainty')
    AND NOT (metadata ? 'parse_error') AND metadata->>'record_kind' IS DISTINCT FROM 'system'
"""


def _origin(conn, scope, record, result, relay, evidence_only):
    def decision(kind, reason, **evidence):
        return {"type": kind, "reason": reason, **evidence}

    hint = record.metadata.get("report_origin", {})
    declared = hint.get("type")
    reference = result["origin"]
    explicit = reference.get("record_id")
    if explicit and declared != "copy_of":
        ids = conn.execute(text(_ORIGIN_RECORD + """
            AND channel = :channel AND conversation = :conversation
            AND metadata->>'team' IS NOT DISTINCT FROM :team
            AND metadata->>'message_id' = :message_id ORDER BY id
        """), {**scope, "channel": record.channel, "conversation": record.record.conversation,
               "team": record.metadata.get("team"), "message_id": reference["message_id"]}).scalars().all()
        if len(ids) != 1 or ids[0] != explicit:
            reason = "ambiguous_origin_reference" if len(ids) > 1 else "invalid_origin_reference"
            return decision("unknown", reason, source_reference=reference, candidate_record_ids=ids), True
    if declared == "copy_of" or explicit:
        target = hint["record_id"] if declared == "copy_of" else explicit
        if explicit and explicit != target:
            return decision("unknown", "conflicting_origin_references", references=[target, explicit]), True
        row = conn.execute(text(_ORIGIN_RECORD + " AND id = :target AND source_time < :available"),
                           {**scope, "target": target}).mappings().one_or_none()
        if row is None:
            return decision("unknown", "invalid_origin_reference", reference=target, metadata=hint or None,
                            source_reference=reference or None), True
        cite = next((c for c in result["context"] if c["record_id"] == target), None)
        return decision("copy_of", "explicit_origin_reference", record_id=target, path=row["path"],
                        locator=row["locator"], target_citation=cite, metadata=hint or None,
                        source_reference=reference or None), True

    if declared == "snapshot_entry":
        if not scope["available"]:
            return decision("unknown", "undated_snapshot", metadata=hint), True
        rows = conn.execute(text(_ORIGIN_RECORD + """
            AND metadata->'report_origin'->>'type' = 'snapshot_entry'
            AND metadata->'report_origin'->>'series' = :series
            AND metadata->'report_origin'->>'entry' = :entry
            AND metadata->'report_origin'->>'revision' = :revision
            ORDER BY source_time, id
        """), {**scope, **hint}).mappings().all()
        if rows and (any(row["body"] != record.body for row in rows) or rows[0]["source_time"] >= scope["available"]
                     or len(rows) > 1 and rows[0]["source_time"] == rows[1]["source_time"]):
            return decision("unknown", "ambiguous_snapshot_origin", metadata=hint,
                            candidate_record_ids=[row["id"] for row in rows]), True
        if rows:
            root = rows[0]
            return decision("repeats", "stable_snapshot_entry_revision", metadata=hint, record_id=root["id"],
                            path=root["path"], locator=root["locator"]), True
        if not relay:
            return decision("unknown", "first_seen_snapshot_entry", metadata=hint), False

    if relay or result["modality"] == "hearsay":
        return decision("unknown", "unresolved_relay"), True
    if evidence_only:
        return decision("unknown", "evidence_only_source"), False
    if declared == "independent":
        return decision("independent", "source_attested_report", metadata=hint), False
    if result["modality"] == "observed" and result["attribution"]["status"] == "resolved":
        return decision("independent", "attributed_direct_observation"), False
    return decision("unknown", "no_origin_evidence"), False


_HISTORY = """
    SELECT e.id AS extraction_id, c.ordinal, r.id AS record_id, r.source_time,
           c.interpretation->>'event_at' AS event_at,
           c.interpretation->'grouping' AS grouping
    FROM import_candidates c JOIN import_extractions e ON e.id = c.extraction_id
    JOIN import_runs u ON u.id = e.run_id JOIN import_records r ON r.id = e.record_id
    WHERE u.projection_id = :projection AND r.dataset_id = :dataset AND r.scenario_id = :scenario
    AND r.source_time < :available AND c.interpretation->>'kind' = :kind
    AND c.interpretation->'grouping'->>'group_id' IS NOT NULL
"""


def _target(row):
    return {key: row[key] for key in ("extraction_id", "ordinal", "record_id", "event_at")}


def _latest_reports(reports):
    clock, latest = reports[-1]
    return [row for at, row in reports if (at, row["source_time"]) == (clock, latest["source_time"])]


def _episodes(rows, event, work):
    by_id = {}
    for row in rows:
        if not row["event_at"] or (clock := datetime.fromisoformat(row["event_at"])) > event:
            continue
        group = row["grouping"]
        by_id.setdefault(group["group_id"], []).append((clock, row))
    for identifier, history in by_id.items():
        history.sort(key=lambda item: (item[0], item[1]["source_time"], item[1]["record_id"],
                                       item[1]["ordinal"], item[1]["extraction_id"]))
        anchor = next((row for _, row in history if row["grouping"]["status"] == "anchor"), None)
        if anchor is None:
            continue
        # Terminal episodes never become eligible again. Reopening starts a new group.
        terminal = [(clock, row) for clock, row in history if row["grouping"].get("terminal")]
        state_rows = terminal or [(clock, row) for clock, row in history if row["grouping"].get("state")]
        states = _latest_reports(state_rows)
        values = {row["grouping"]["state"] for row in states}
        # Progress reports do not replace assignment evidence. An unresolved
        # reassignment does replace it, preventing a fallback to the old owner.
        assignments = [(clock, row) for clock, row in history if row["grouping"]["state"] == "assigned"] if work else []
        latest_assignments = _latest_reports(assignments) if assignments else []
        yield identifier, anchor, states, next(iter(values)) if len(values) == 1 else None, bool(terminal), latest_assignments


def _group(conn, scope, result, config, blocked, evidence_only):
    kind = result["kind"]
    work = kind == "work"
    name = result["name"]
    subject = result["resolved_subject_id"]
    state = result["work_state" if work else "occurrence_state"]
    reference = result["work_reference" if work else "occurrence_reference"]
    rule = config.get("occurrence_grouping", {}).get(name) if not work else None
    assignee = result["resolved_assignee_id"] if work else None
    terminal = state in _WORK_TERMINAL if work else state == "closed"
    evidence = {"dataset_id": scope["dataset"], "scenario_id": scope["scenario"],
                "kind": name, "subject_id": subject, "assignee_id": assignee,
                "reported_reference": reference, "rule": rule, "event_at": result["event_at"],
                "source_available_at": result["source_available_at"]}

    def decision(status, reason, **details):
        return {"status": status, "reason": reason, "evidence": evidence, **details}

    def anchor(reason, **details):
        if evidence_only:
            return decision("unresolved", "evidence_only_source")
        cite = result["citation"]
        key = json.dumps([scope["record"], kind, name, cite["start"], cite["end"], reference], separators=(",", ":"))
        return decision("anchor", reason, group_id=sha256(key.encode()).hexdigest(), reference=reference,
                        state=state or (None if work else "open"), **details)

    if blocked:
        return decision("unresolved", "non_original_report")
    if kind == "equipment":
        return decision("unresolved", "equipment_observation")
    if kind == "personnel":
        return decision("unresolved", "personnel_observation")
    if not result["groupable"]:
        return decision("unresolved", "non_factual_report")

    event = datetime.fromisoformat(result["event_at"]) if result["event_at"] else None
    opens_work = work and (state == "assigned" or state in {"planned", "requested"} and reference is not None)
    can_infer = (bool(subject and assignee and result["resolved_subject_type"] != "contact") if work else
                 bool(rule and subject and result["resolved_subject_type"] in rule["asset_types"]))
    episodes = []
    if (reference or can_infer) and event and scope["available"] and event <= scope["available"]:
        if reference:
            condition = "c.interpretation->'grouping'->>'reference' = :reference"
        else:
            condition = ("c.interpretation->'grouping'->>'group_id' IN ("
                         " SELECT root.interpretation->'grouping'->>'group_id' FROM import_candidates root"
                         " WHERE root.interpretation->'grouping'->>'status' = 'anchor'"
                         " AND root.interpretation->>'kind' = :kind AND root.interpretation->>'name' = :name"
                         " AND root.interpretation->>'resolved_subject_id' = :subject)")
        rows = conn.execute(text(_HISTORY + " AND " + condition), {**scope, "kind": kind, "name": name,
                            "subject": subject, "reference": reference}).mappings()
        episodes = list(_episodes(rows, event, work))

    eligible = []
    for identifier, root, states, current, ended, assignments in episodes:
        root_group = root["grouping"]
        root_evidence = root_group["evidence"]
        if (not work or not reference) and root_evidence["kind"] != name:
            continue
        if (not reference and root_evidence["subject_id"] != subject or
                subject and root_evidence["subject_id"] and subject != root_evidence["subject_id"]):
            continue
        if reference:
            if ended != (not work and state == "reopened"):
                continue
        elif ended or (work and (opens_work or
                                 {row["grouping"]["evidence"]["assignee_id"] for row in assignments} != {assignee})):
            continue
        elif not work and (state == "reopened" or current not in rule["eligible_states"] or
                           (event - datetime.fromisoformat(root["event_at"])).total_seconds() > rule["window_seconds"]):
            continue
        match = {"group_id": identifier, "anchor": _target(root), "prior_state": current,
                 "state_evidence": [_target(row) for row in states], "reference": root_group["reference"]}
        if work and not reference:
            match["assignment_evidence"] = [_target(row) for row in assignments]
        eligible.append(match)

    eligible.sort(key=lambda match: match["group_id"])
    if len(eligible) > 1:
        return decision("unresolved", "ambiguous_reference" if reference else "ambiguous_inference", candidates=eligible)
    if eligible:
        match = eligible[0]
        if not work and state == "reopened" and not evidence_only:
            return anchor("explicit_reopening", previous_episode=match)
        return decision("matched", "explicit_reference" if reference else "work_assignment" if work else "equipment_window",
                        group_id=match["group_id"], reference=match["reference"],
                        state=None if evidence_only else state, terminal=terminal and not evidence_only,
                        target=match)
    ineligible = [{"group_id": identifier, "anchor": _target(root)} for identifier, root, *_ in sorted(episodes)]
    if terminal or work and not opens_work:
        return decision("unresolved", "reference_not_eligible" if reference else "no_eligible_target",
                        candidates=ineligible)
    if reference and (episodes or not (opens_work or state in {"open", "reopened"})):
        # A new explicitly named opening can reuse a closed episode's label, but
        # neither an update nor a contradictory subject can silently adopt it.
        if not work and state == "open" and episodes and all(ended for _, _, _, _, ended, _ in episodes):
            return anchor("new_episode_after_closure")
        return decision("unresolved", "reference_not_eligible", candidates=ineligible)
    return anchor("source_described_work" if work else "separate_episode")


def apply_grouping(conn, projection, record, result, config, relay):
    scope = {"dataset": record.dataset, "scenario": record.scenario, "record": record.id,
             "available": record.source_time if result["source_available_at"] else None, "projection": projection}
    evidence_only = evidence_only_source(record)
    origin, blocked = _origin(conn, scope, record, result, relay, evidence_only)
    result["origin"] = {**origin, "policy_version": POLICY_VERSION}
    if blocked:
        result["projectable"] = False
    if result["kind"] in {"occurrence", "work", "equipment", "personnel"}:
        result["grouping"] = {
            **_group(conn, scope, result, config, blocked, evidence_only), "policy_version": POLICY_VERSION,
        }
        if result["kind"] == "work" and result["grouping"]["status"] == "matched":
            result["work_target"] = result["grouping"]["target"]
