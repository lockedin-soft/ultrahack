# Frontend–backend contract for the existing workspace

Keep the Dashboard, Map, incident pages, and Activity screens. Replace their fixture imports with adapters that feed the existing props.

## Screen mapping

| Existing screen | Reads available today | Backend work needed |
| --- | --- | --- |
| Map and Reported facts | `/api/facts` lists current values by stable asset ID. The keyed read returns the report, evidence, and conflicts. The Winter storm Aurel Map already uses these reads. | Provide a replay catalog and a timestamp index for the map replay. Expose actual isolation, planned work, or restoration evidence before enabling those labels from backend data. |
| Dashboard | The map and assets-out count use the facts snapshot. `grid-v3` exposes figure facts and the press feed. `/api/incidents` supplies incidents and workbook actions for the action counts. | Provide crisis metadata and the verified crisis-wide customer outage total. |
| Incident detail | The map, log, and fact conflicts use the reported assets. `/api/incidents` supplies stable IDs, phases, actions, people, and a site diagram with reported equipment conditions. | Provide detailed switchyard wiring where source schematics exist. |
| Activity and incident log | The replay can use claim history from the projected fact keys available at the end of replay. | The full log needs an authorized chronological feed with display text, source attribution, incident links, and a stable cursor. `/api/source-evidence` uses an importer credential and pages by record ID. |
| Assistant, search, notifications, settings | The workspace can sign users in. | Each feature needs its own contract when it is wired. The replay reads below cover the operational screens above. |

## Shared replay scope

Use the same `scenario_id`, `projection_id`, `valid_at`, and `known_at` for every read at a given playhead. `projection_id` selects the fact projection. `valid_at` is the exercise time and moves with the playhead. `known_at` freezes which database records and corrections the replay can use. Scope is attached to each request and response so the frontend can discard a response for an earlier selection.

- Use UTC ISO 8601 instants on the wire and the scenario's IANA timezone for display. In Winter storm Aurel, `2027-01-19T16:45:00Z` displays as **17:45** in Brussels.
- Keep `observed_at` and `source_available_at` distinct. An imported fact becomes visible by exercise time when both the observation and source availability have passed. `known_at` can reflect import time. Use the source or observation time for the UI's report timestamp.
- Resolve stations and circuits with `station:<geo_node_id>` and `circuit:<branch_uid>`. Store incident membership by those IDs. A circuit can belong to multiple incidents, and each incident reads the same underlying fact.
- Use **Winter storm Aurel** for the display title and **Exercise replay** for the mode. Keep `SYN-2027-S1` and projection IDs in request scope.

## Reads available today

| Request | Response and use |
| --- | --- |
| `GET /api/facts?scenario_id=…&projection_id=…&valid_at=…&known_at=…` | `{ scenario_id, projection_id, config_version, observation_time, knowledge_time, facts }`. The list requires `projection_id`. Each fact has `fact_key`, `subject_id`, `property`, `value`, `claim_id`, `observed_at`, and `known_at`. Join `subject_id` to map geometry. |
| `GET /api/facts?scenario_id=…&projection_id=…&valid_at=…&known_at=…&include_press=true` | Adds `press_updates`, ordered newest first, from source-backed releases, press statements and recorded answers. Each item has `id`, `at`, `kind`, `status`, `lang`, `title`, `to`, `by`, and `source` with the original record ID, path and locator. Count only items with `status: sent` in the sent total. |
| `GET /api/facts?fact_key=…&scenario_id=…&projection_id=…&valid_at=…&known_at=…` | `{ fact_key, scenario_id, projection_id, config_version, observation_time, knowledge_time, fact, evidence, conflicts }`. A missing current value is `fact: null`. Use the evidence item with the current `claim_id` for its source and citation. The `/api/facts/{fact_key}` route is equivalent in FastAPI. |
| `GET /api/tasks?scenario_id=…&projection_id=…&valid_at=…&known_at=…` | Rule-generated tasks with a subject, triggering claim, optional assignee role, and due time. |
| `GET /api/incidents?scenario_id=…&projection_id=…&valid_at=…&known_at=…` | The protected incident read returns a stable `title`, ordered `phase_markers`, `closed_at`, `actions`, `people`, and `site` alongside each incident, with top-level `crisis_actions` and `unassigned_actions`. A phase marker carries `at`, `available_at`, `state`, `text`, `report_id`, and source evidence. |

Workbook actions carry `id`, `title`, `owner`, `recorded_at`, `scope`,
`incident_id`, `reported_status`, `reported_status_text`, `closed_at`,
`status_history`, and `sources`. Scope is `incident`, `crisis`, or
`unassigned` when the action cannot be linked confidently. The logged time
comes from the time column.
The `reported_status` field uses `open`, `in_progress`, `prepared`, or
`completed` when the status column supports it. A bare `closed` has a null
`closed_at` and an empty history. A timed completion carries its written
clock in `status_history[].at` and appears once both the action row and
completion time are visible. A uniquely matching earlier open row keeps its
ID and gains the completion row as a second source.

`site` contains a title, node groups, and links between registered asset IDs.
The backend groups station nodes by site and includes branches within those sites
and affected circuits with their endpoints. A transformer is a circuit node
with its own ID and a link to each of its CSV endpoints. An incident without
registered grid assets has a null site.

Each node's `states` list contains cited observations visible at the replay
playhead. An entry carries `at`, `available_at`, `state`, `status`, the reported
`component`, its `component_type`, `detail`, and its `source`. An empty list means the node's condition
is unknown. Attach reports about components such as disconnectors to their
registered station node when the grid has no separate component IDs. A report
that a component is ready for switching leaves energization unknown.

Each entry in `people` contains the contact `id`, `name`, `role`, `team`, and
`organisation` from the scenario roster. The `first_seen_at` and
`first_seen_source` fields identify the earliest linked report that names
the person in a confirmed role or that the person authored. The backend links
reports through existing incident membership or an unambiguous grid asset or
site mention. Assignments and `presence_history` include the reported time,
source availability time, location, and cited evidence. `on_site` reflects
the latest reported presence at the playhead and is null before any presence
report. A roster role or email recipient has no effect on on-site status.

Treat `source_available_at` on a fact or claim as optional for compatibility with the shared S1 deployment. Imported evidence can also supply it in `provenance`. The map renders `out_of_service`, `restricted`, and `in_service` using its existing status styles. A station or circuit with no status stays neutral.

`grid-v3` figure facts use `customers_without_power`, `offshore_lost_mw`,
`imports_mw`, and `load_shedding`. They add `scope`, `scope_label`, and
`approximate`. Read `crisis` scope for crisis-wide values. Preserve the region
and estimate marker of `service_area` counts. A crisis-wide customer count
requires an explicit whole-crisis report.

## Proposed workspace reads

These are request and response contracts for the backend work. The existing facts URLs above remain usable during the transition.

| Request | Response |
| --- | --- |
| `GET /api/workspace/scenarios` | `{ scenarios: ScenarioReplay[] }`. Each entry supplies the title, replay window, default projection, and frozen knowledge cutoff. The existing Map picker and Dashboard entry can share it. |
| `GET /api/workspace/scenarios/{scenario_id}/snapshot` | `WorkspaceSnapshot`. Read at the playhead for the Dashboard. It supplies the crisis phase, figures, incident cards, latest highlights, and counts. Use the same scope on Map and Reported facts. |
| `GET /api/workspace/scenarios/{scenario_id}/incidents/{incident_id}` | `{ scope, incident: IncidentDetail }`. Use a stable incident ID in the existing deep link. Includes current detail and asset IDs for scoped Map reads. |
| `GET /api/workspace/scenarios/{scenario_id}/timeline` | `{ scope, entries: LogEntry[], visible_count, next_after: string \| null }`. Accept optional `incident_id`, `limit`, and opaque `after`. Order by `(at DESC, id DESC)`. `visible_count` is the count before pagination. Use the same feed for Activity and incident logs. |

The three scoped reads accept `projection_id`, `valid_at`, and `known_at` as query parameters. For these proposed reads, `scope` echoes the effective required parameters using the names in `ReplayScope`. The existing facts reads echo the cutoffs as `observation_time` and `knowledge_time`.

### Required payloads

```ts
type Instant = string;
type AssetId = `station:${string}` | `circuit:${string}`;

type ReplayScope = {
  scenario_id: string;
  projection_id: string;
  valid_at: Instant;
  known_at: Instant;
};

type ScenarioReplay = {
  id: string;
  title: string;
  description: string;
  location: string;
  mode: 'exercise_replay';
  timezone: string;
  level: 1 | 2 | 3;
  replay: {
    start_at: Instant;
    initial_at: Instant;
    end_at: Instant;
    projection_id: string;
    known_at: Instant;
    marker_times: Instant[];
    milestones: { at: Instant; label: string; detail: string }[];
  };
};

type Phase = {
  at: Instant;
  state: 'out' | 'at_risk' | 'restored' | 'planned' | 'under_control' | 'normal' | 'unknown';
  text: string;
};

type Source = {
  label: string;
  record_id: string | null;
  locator: string | null;
};

type Figure = {
  key: string;
  label: string;
  value: number | string | null;
  unit: string | null;
  observed_at: Instant | null;
  source: Source | null;
};

type IncidentSummary = {
  id: string;
  number: number;
  title: string;
  description: string;
  location: string;
  region: 'north' | 'south' | 'national';
  kind: 'line' | 'substation' | 'system';
  asset_ids: AssetId[];
  phase: Phase | null;
  started_at: Instant | null;
  solved_at: Instant | null;
  figures: Figure[];
  counts: {
    actions_open: number | null;
    actions_waiting: number | null;
    conflicts_open: number | null;
    people: number | null;
    log_entries: number | null;
  };
  log_marker_times: Instant[];
};

type LogEntry = {
  id: string;
  at: Instant;
  incident_ids: string[];
  kind: 'log' | 'action' | 'chat' | 'call' | 'email' | 'transcript' | 'note' | 'social' | 'press';
  title: string;
  original: string | null;
  language: string | null;
  sender: string | null;
  source: Source;
  disputed: boolean;
};

type AttentionItem = {
  id: string;
  incident_id: string | null;
  title: string;
} & (
  | { kind: 'conflict'; fact_key: string; values: [string, string] }
  | { kind: 'action'; owner: string; opened_at: Instant; status: 'waiting_parts' | 'waiting_response' | 'blocked' }
);

type WorkspaceSnapshot = {
  scope: ReplayScope;
  crisis_phase: Phase | null;
  incidents: IncidentSummary[];
  figures: Figure[];
  counts: {
    incidents_open: number;
    incidents_solved: number;
    incidents_upcoming: number;
    assets_out: number | null;
    assets_isolated: number | null;
    conflicts_open: number | null;
    actions_waiting: number | null;
  };
  attention: AttentionItem[];
  highlights: LogEntry[];
};
```

Use the figure keys `customers_without_power`, `offshore_lost_mw`, `imports_mw`, and `load_shedding` for the existing dashboard. Keep customer counts separate from interrupted load in MW. `marker_times` lists timestamps for the full replay at its frozen knowledge cutoff. Milestones are published replay labels. The feed limits entry content to the selected playhead. `log_marker_times` on each card lists the incident's visible updates, so the card can draw its activity bars without loading log text.

`IncidentDetail` extends `IncidentSummary` with the following fields. Its log uses the timeline route with the incident ID.

| Field | Required contents |
| --- | --- |
| `phase_markers` | The incident phases visible at the playhead, ordered by `at`. `started_at` from the summary is the first visible phase time, or `null` for an upcoming incident. |
| `people` | `id`, `name`, `role`, `team`, `organisation`, `first_seen_at`, `on_site`. Membership is explicit or source-backed. |
| `actions` | `id`, `title`, `owner`, `status`, `opened_at`, `due_at`, `closed_at`, `detail`, `source`. Statuses are `planned`, `in_progress`, `waiting_parts`, `waiting_response`, `blocked`, or `completed`. |
| `conflicts` | `id`, `fact_key`, `subject_label`, `property`, two reports with `claim_id`, `value`, `at` and `source`, `status`, optional `impact` and `suggestion`, and nullable `resolution` with `operator_id`, `reason`, and `at`. Reuse the backend conflict and resolution records. |
| `site` | Nullable site schematic with a title, optional subtitle, ordered groups, nodes, optional utilities, and links between node IDs. Each node has a label, optional code and exit label, and its status at the snapshot time. |

## Completion checks

1. **Map and evidence.** With one scope, a station badge and its expanded report agree on the current claim. Scrubbing back across source availability removes both. A late response cannot overwrite the newer scope.
2. **Dashboard and incidents.** Winter storm Aurel loads from the scenario catalog. Arlon–Bastogne opens by stable ID and draws its linked circuits. The same circuit keeps the same reported value across Map and incident detail.
3. **Replay.** At a fixed projection and knowledge cutoff, returning to a playhead position reproduces the same facts, counts, and visible log entries. Timeline paging has stable order across timestamp ties.
4. **Missing and failed reads.** `200` with empty arrays or `null` represents missing data at a valid scope. `404` represents an unknown or mismatched scenario, projection, or incident. `422` represents invalid input. Workspace reads use the signed-in session and return `401` or `403` for access failures. Transport and server failures show an unavailable state. Reserve `0` for an actual zero count.

### Source files

[Current API routes](../backend/app/main.py) · [Fact responses](../backend/app/claims.py) · [Existing frontend models](../web/src/incident/model.ts) · [Dashboard consumers](../web/src/dashboard/Dashboard.tsx) · [S1 facts adapter](../web/src/map/winter-storm-facts.ts)
