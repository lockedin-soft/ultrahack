# Ultrahack

Crisis response intelligence workspace with a standalone backend and
infrastructure foundation. The backend and frontend ship together in one
container image. Conversational imports require a dedicated bearer token;
the other demo APIs do not include authentication.

## Local development

Requires Node.js 22.12+, npm, Python 3.12+, and a PostgreSQL instance.

```sh
npm ci
npm run typecheck
npm run build
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://postgres:postgres@127.0.0.1:5432/ultrahack
alembic upgrade head
uvicorn backend.app.main:app --host 127.0.0.1 --port 8080
```

Open `http://127.0.0.1:8080`. The API exposes `/healthz` for process health
and `/readyz` for database and migration readiness.

## PostgreSQL and combined application

Docker Compose starts an isolated PostgreSQL service and the combined
application:

```sh
docker compose up -d db
docker compose build app
docker compose run --rm app alembic upgrade head
docker compose up app
```

Reset the local database with `docker compose down -v`.

## Generic claims backend

The backend stores normalized claims and immutable fact projections in the
Ultrahack database. Load a versioned declarative profile, then load shared
references and submit scenario-scoped claims:

```sh
curl -X POST http://127.0.0.1:8080/api/configurations \
  -H 'content-type: application/json' \
  --data '{"yaml":"version: demo-v1\nthings: {}\nproperties:\n  status: {datatype: text}\npolicies:\n  conflict_window_minutes: 15\n  freshness_minutes: {status: 60}\n  tolerances: {}\n  authority: {unmapped_rank: 0, role_ranks: {}, source_roles: {}}"}'
curl -X POST http://127.0.0.1:8080/api/reference-records \
  -H 'content-type: application/json' \
  --data '{"config_version":"demo-v1","records":[{"id":"asset-1","reference":"asset-1","type":"asset"}]}'
curl -X POST http://127.0.0.1:8080/api/claims \
  -H 'content-type: application/json' \
  --data '{"scenario_id":"scenario-a","config_version":"demo-v1","subject_ref":"asset-1","property":"status","value":"ready","source_id":"operator","observed_at":"2026-01-01T00:00:00Z"}'
curl 'http://127.0.0.1:8080/api/facts/asset-1.status?scenario_id=scenario-a'
```

List current reported facts without supplying a key:
`GET /api/facts?scenario_id=…&projection_id=…&valid_at=…&known_at=…`.
The list requires an explicit projection and returns one surviving report per
`fact_key`, ordered by key. Both `GET /api/facts?fact_key=…` and
`GET /api/facts/{fact_key}` still return the report, its evidence and conflicts.

`/api/claims/{id}/retract` records a retraction without deleting evidence. Fact
reads fall back to the latest surviving observation; historical reads before
the retraction do not show it.

Fact reads also return `conflicts`, with both reports, their source roles and
ranks, and any visible operator decision. A conflict records two incompatible
reports from different `source_id`s. Their observation gap must be at most
both the configured window and freshness limit; numeric differences must
exceed the configured tolerance. Set freshness for every property and a
tolerance for every numeric property. `policies.property_overrides` can
override window, freshness, tolerance, or authority for one property.
`authority.source_roles` maps source IDs to roles, `role_ranks` ranks the
roles, and `unmapped_rank` explicitly ranks unlisted sources. Rank indicates
preference; it does not change fact selection or close a conflict.

To correct a report, submit another claim with `corrects_claim_id` set to the
original claim ID. The source, scenario, projected subject and property must
match. The original remains inspectable but is no longer active when the
correction is visible at both requested times. Retractions likewise preserve
evidence. Neither a correction nor a retraction closes a recorded conflict.

To close a conflict, `POST /api/facts/{fact_key}/conflicts/{id}/resolve` with
`scenario_id`, `projection_id`, `operator_id`, and `reason`. An optional ISO-8601
`valid_at` sets the decision's observation time; the backend records the
knowledge time. The decision closes only that pair in that projection, does
not rewrite the fact, and is hidden from reads before either decision clock.

Registering YAML does not switch existing default fact reads. An unpinned read
uses the newest projection with evidence for the requested scenario at the
knowledge cutoff. `/api/rebuild` creates a separate projection from resolved,
non-retracted source claims compatible with the target profile. Pass its ID
to inspect the rebuild, including an empty result, or the original ID to
inspect the old projection. Ambiguous and unmatched references never update
an asset.
Older stored profiles without conflict policy remain readable and unchanged;
rebuild under a new profile to evaluate their evidence for disagreements.

### Supplied grid world model

From the repository root, with the local Python setup above and `DATABASE_URL`
pointing at an Ultrahack database:

```sh
alembic upgrade head
python -m backend.grid_dataset
```

The loader registers the vocabulary and policies in `data/ontology/grid-v1.yaml`.
The supplied Elia exercises under `data/1_dataset_for_teams/` provide all of
the reference entities for this model. The loader reads the two grid CSVs and the
registered S1, S2 and S3 rosters. Before registering any references, it
checks those exact bytes against `data/ontology/elia-reference-manifest.json`.
Other scenario directories are outside this reference inventory.

| Entity | Source and identity |
| --- | --- |
| Station | `grid/stations.csv`, keyed by `geo_node_id` |
| Circuit | `grid/circuits.csv`, keyed by `branch_uid` and linked to its two station endpoints |
| Contact and organization | Each scenario's `roster_crisis_contacts.csv`, with contact identity by email, scenario roster entries and organization links |

The profile supports incident events, operating status and interrupted load
for stations and circuits, and availability for contacts. Reference loading
creates a projection with an empty fact history. Scenario source records
supply the evidence for imported facts. Projections identify the profile and
extractor version, and facts and disputes are scoped to the source scenario.
Stations and circuits can share identifiers across scenarios while their
operational state stays separate.

The loader prints the configuration version, projection ID and reference
count. Run once per configuration version. To register a revised profile,
pass `--profile path/to/profile.yaml` with a new `version`. Existing
references and fact history are retained.

Use the stable station and branch IDs (`station:<geo_node_id>`,
`circuit:<branch_uid>`) or exact, unique aliases from the supplied data.
For example, `Bastogne 220 kV` identifies one node; `Bastogne` is ambiguous
between voltage levels and is retained as evidence without changing either
node. Contacts can be referenced by email or unique name; use the roster
email as the normalized `source_id`. The profile's authority and timing
values are exercise settings, not operating standards. It creates no tasks
unless a separate version explicitly declares rules.

For a normalized-claim smoke test, submit the example payloads in
`data/ontology/scenario-claims.json` on a test database. These fixtures cite
the supplied exercises. The scenario importer reads the original source
records through its own entry point below.

```sh
curl -fsS http://127.0.0.1:8080/api/claims \
  -H 'content-type: application/json' \
  --data-binary @data/ontology/scenario-claims.json
curl -fsS 'http://127.0.0.1:8080/api/facts/station:328.incident_event?scenario_id=SYN-2027-S1&valid_at=2027-03-01T00:00:00Z&known_at=2027-03-01T00:00:00Z'
```

Each claim retains its source, exercise document reference and both clocks.
Use the returned `projection_id` to pin fact and task reads when comparing
results across builds. The loader does not parse the scenario documents.

### Scenario evidence import

The synchronous client imports Teams, WhatsApp, Jabber, email, call notes,
briefing transcripts, Excel logs, EECOMM PDF pages, Word forms and releases,
HTML press, monitoring/SMS CSVs and notes. It does not send messages,
generate tasks or require a subsequent rebuild.

See the [coverage reconciliation and S2/S3 continuation plan](docs/import-coverage.md)
for the retained handoff, execution gates and post-run checks.

1. Stop any legacy import worker before upgrading with `alembic upgrade head`.
   Register the ontology and known references using `python -m backend.grid_dataset`.
   Select a registered `config_version` with no `task_rules`.
2. Set the same private `ULTRAHACK_IMPORT_TOKEN` on the server and client.
   Set `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` and `OPENROUTER_PROVIDER`
   on the client only, for an authorized run. Use a standard key/workspace with no BYOK,
   private price overrides, or account-level paid plugins. The provider
   must be an exact endpoint tag, not a routing fallback.
   `OPENROUTER_MAX_OUTPUT_TOKENS` defaults to 4096. No model is selected
   by default; `mistralai/ministral-14b-2512` with `mistral/zdr` is an
   evaluation candidate, not an accepted production choice.
3. Run from the repository root. Files are read locally by the client.
   Use `--dataset-root` to override `data/1_dataset_for_teams`.

   ```sh
   python -m backend.import_conversations --api-url http://127.0.0.1:8080 \
     --dataset elia-exercise --scenario SYN-2027-S1 --config-version grid-v1
   ```

   Repeat `--scenario` to include `SYN-2027-S2` or `SYN-2027-S3`.
   The client registers source evidence and submits grounded extractions through
   the protected ontology endpoints. Neither the client nor OpenRouter needs
   database access. The old import start and status endpoints are gone.

The client accounts for each selected scenario file. READMEs and OS metadata
are excluded; grid files and contact rosters use the shared reference loader.
Unreadable or unsupported content is reported as incomplete even when other
passages were recovered. There is no OCR. Drafts and EECOMM snapshots remain
inspectable evidence, not proof of publication, completion or a new observation.

The client logs progress, unavailable payloads and failures locally and prints
a final run ID, projection ID, charge totals and completeness result. It
bounds each call before dispatch against the $1 USD ceiling. Unknown charges
consume their full bound; it does not retry provider calls or resume
automatically. A failed or budget-stopped run exits nonzero and keeps the
evidence already written. Use the reported `projection_id` for fact reads:
`valid_at` cannot see a report before it was available in exercise time, and
`known_at` cannot see it before the actual import.

Browse saved source records with `GET /api/source-evidence` and the same
scenario, projection and clock parameters. Supply the `ULTRAHACK_IMPORT_TOKEN`
as a bearer token. Records include recovered text, file path, version hash and
record locator. The read includes records first registered in this projection
or with an extraction receipt in it by `known_at`. It excludes source times
after `valid_at`; a missing source time stays unknown. Saved interpretations
include their modality and citations; `claim_id: null` means that
interpretation did not project a claim. A plan or request in this evidence
list is not a reported fact.

Pages default to 50 records (`limit` 1–100). Pass `next_after` as `after` for
the next page, keeping the scope and clocks fixed; `null` marks the last page.

In PostgreSQL, join `import_extractions.record_id` to `import_records.id`
for the file version, record clock and text, and `import_candidates.extraction_id`
to `import_extractions.id` for accepted and rejected candidates, citations,
modality, and optional projected `claim_id`. Absent attachments are not corroboration.
Literal extracted values retain their own `value_citation` within the supporting
line or clause. Missing or repeated excerpts within that selection are rejected;
finding an exact quote does not override subject, time, or modality checks.

`import_runs` groups source and extraction receipts by the client run ID; new
rows are not server jobs. `import_run_sources` holds per-file dispositions,
partial-read errors and unavailable references. The client prints counts for
those dispositions and unprocessed sources. Extraction failures and unparsed
model responses remain in `import_extractions`. Earlier history is preserved.

#### Validate locally without provider calls

With `DATABASE_URL` targeting a disposable PostgreSQL instance and `pytest`
and `httpx` installed, run:

```sh
python -m pytest -q
```

The test client creates isolated schemas and runs the migrations. The
full-corpus test uses a deterministic empty provider to exercise all 309 files
through parsing, evidence registration, native-tool request preparation and
receipt storage. Set `ULTRAHACK_OFFLINE_REPORT` to a new path outside the dataset
to retain the report. Coverage of these records measures pipeline accounting.
Extraction accuracy requires source-reviewed proposals and actual outputs.

The initial labels in [reviewed-extraction-cases.json](tests/reviewed-extraction-cases.json)
contain six iteration and two held-out cases per scenario. The preflight tests
verify source digests, locators, spans and split membership. Compare candidates
and facts separately. For a mismatch record the parsed source, prepared
request, unchanged response, acceptance or rejection, and the fact read with
both cutoffs. Compare with a source-reviewed control through the same API.
The fixture knowledge cutoffs are relative to the clock documented in the
labels. Use equivalent cutoffs when comparing independent imports.

#### Verify a pinned scenario

Use an isolated PostgreSQL target and register the ontology and reference data as
above. Download the LOCK-30 coverage register for the pinned corpus. Provide it
as `--manifest` to check paths and SHA-256 digests before model dispatch. Use a
fresh projection or database when capturing a complete set of responses. An
existing interpretation can be reused without a new model call or response.

Run the importer with your chosen scenario and add
`--manifest lock-30-coverage-register.json --report import-report.json`.
For an authorized live run, add `--save-responses saved-responses.jsonl`.
The private capture preserves each attempt's final disposition after the
budget and charge checks. A failed or stopped attempt replays as such.
Replay with `--replay-responses` on the same importer revision, corpus
and profile. Version 4 saves the ordered messages and effective tool schema
with each attempt and binds them to the model/provider version. Replay also
supports version 3 request hashes and makes no provider calls. A missing
saved attempt fails that record. See the [extraction validation runbook](docs/validation.md)
for the offline gate and capture reconciliation. For example, replay S2 with:

```sh
python -m backend.import_conversations --api-url http://127.0.0.1:8080 \
  --dataset elia-exercise --scenario SYN-2027-S2 --config-version grid-v1 \
  --manifest lock-30-coverage-register.json --replay-responses saved-responses.jsonl \
  --report replay-report.json
```

Check the file and record outcomes in the report, including empty responses,
reused results, exclusions, known unavailable children and unattempted
records. A complete parse inventory can still have an incomplete extraction
run. Compare source locations as well as file counts. For S2, reconcile 107
scenario files and six shared files, then use the reported projection ID with
`GET /api/facts/station:810.operating_status`, `scenario_id=SYN-2027-S2` and
`known_at` after the import. At `valid_at=2027-02-11T08:41:00Z` expect evidence
from `teams/General.json` at `/messages/36` with `observed_at=08:40Z` and
`source_available_at=08:41Z`. The plan at `/messages/27` contributes no
restoration fact. Inspect the returned evidence or the cited claim through
`GET /api/claims/{claim_id}`. A second replay against the same target should
reuse the interpretation and keep claim and fact counts unchanged. Supply the
same explicit exercise and import cutoffs when comparing historical results.
Report model misses separately from input coverage and distinguish curated
fixture responses from recorded model output.

#### Incident projection

`GET /api/incidents` uses the source-evidence token and accepts the same scenario,
projection, exercise-time and knowledge-time scope as the facts API. It builds
the incident view from retained import interpretations. The case-opening policy
checks the verified role and asset area. A confirmed opening occurrence can open
a case for several resolved assets. Recovery reports update the case. An
authorized report explicitly closing the incident can close it.

The S1 exercise policy trusts the pinned control-room workbook for its authored
incident rows. It anchors those clocks to the exercise date in Brussels and
treats a written closure marker on a closed row as an incident decision. Each
decision carries its original source citation.

Run this command to replay the reviewed S1 source reports locally.

```sh
python -m backend.replay_incidents --scenario SYN-2027-S1 \
  --interpretations tests/fixtures/s1-incident-report-review.json
```

The review file records selected source interpretations and the exercise
authority policy. Each quote is checked against the original corpus. The script
reports the total source records read and the number reviewed. The replay runs
offline and accepts optional status evidence with `--saved-facts`. The output
contains each opening report, update, review decision and explicit closure.

#### Occurrence grouping and report origins

The import matches a grounded, unambiguous occurrence or task reference in
the same scenario. Without an explicit reference, equipment grouping is off
unless the selected ontology version declares a policy for that occurrence
type. Example opt-in rule:

```yaml
occurrence_grouping:
  equipment_failure:
    asset_types: [circuit]
    window_seconds: 900
    eligible_states: [open, active, reopened]
```

Inferred matches require the same resolved affected asset, an eligible
episode and a known event time within the inclusive window from its opening.
Closed episodes are never reopened in place. Without a task reference, work
reports require a unique match on work kind, resolved asset and assignee
against the latest supported assignment. An unresolved or conflicting
reassignment prevents inference from an older assignment. An unresolved
completion has no effect. Source-described assignments and completions are import evidence,
not new entries in the generated tasks API.

Normalized source readers can supply `metadata.report_origin` with source
evidence: `type: copy_of` with `record_id` and `evidence`; `type: independent`
with `evidence`; or `type: snapshot_entry` with `series`, `entry`, `revision`
and `evidence`. Use a source-authored stream, entry and occurrence/revision
identity, not a row number or a hash of the reported value. `evidence`
describes the source field or reference supporting the classification. A
snapshot repeat needs a unique earlier origin with that identity and matching
content. A conversational forward such as `Forwarded from message 123: …`
links only when the native message ID identifies a unique earlier record and
the copied passage is cited. A generic forward marker and matching text
leave the origin unknown. Copies, repeats and unresolved forwards retain
their citations but do not project another observation or change a lifecycle.
Evidence-only drafts and exports can link to eligible existing groups, but do
not start an episode, change its lifecycle, or establish an independent report.

Inspect `import_candidates.interpretation->'grouping'` and `->'origin'` for
policy version, match reason, candidate/target evidence and lifecycle state.
Group IDs are scoped to the import projection and scenario. The selected
configuration and extractor/grouping versions are pinned on `import_runs`.

### Declarative tasks

Add `task_rules` to a versioned profile to generate tasks from the projected
timeline of a resolved subject property. For example:

```yaml
roles:
  reviewer: {}
task_rules:
  inspect:
    trigger: {kind: duration, property: status, duration_seconds: 60}
    condition: {equals: ready}
    action: {kind: create_task, title: Inspect item, deadline_seconds: 120, assignee_role: reviewer}
```

`occurrence` fires at the start of a matching run and does not take
`duration_seconds`. `duration` fires when a matching run reaches its required
duration, including exactly at the boundary. Repeated matching reports do not
restart a run. `equals` is a typed scalar for the trigger property. The deadline
is the trigger time plus the required `deadline_seconds`. Both offsets take
non-negative integer seconds. `assignee_role` is optional and must reference
a declared role; no messages are sent.

Set `condition.requires_no_open_conflict: true` to block new tasks while the
trigger property has an open conflict for that subject, scenario and
projection at the evaluation's two cutoffs. The default does not gate on
conflicts. After the operator resolves all visible conflicts for that fact,
evaluate again. This does not reset the trigger/deadline or revoke a task
already issued.

Claim submission evaluates rules for the affected subject and property.
`POST /api/tasks/evaluate?scenario_id=…&projection_id=…&valid_at=…&known_at=…`
evaluates a scenario at supplied clocks without needing a new claim (for example
when a duration elapses). `GET /api/tasks` uses the same query parameters and
never creates tasks. Add `due_by` for an inclusive deadline cutoff.
Omitted clocks use the same rules as fact reads.

Tasks are issued once per matching run, rule, scenario and projection. Each
task cites the claim that started the run and retains its trigger, knowledge
and deadline timestamps. Retraction can prevent a new task from being issued
but does not erase tasks already issued. A rebuild evaluates the new profile
against its own replayed facts; read either projection explicitly to compare
results without changing old tasks.

Run the focused checks against PostgreSQL as a role that can create schemas:

```sh
python -m pip install -r requirements.txt pytest httpx
DATABASE_URL=postgresql+psycopg://postgres:postgres@127.0.0.1:5432/ultrahack \
  python -m pytest -q tests/test_grid_dataset.py tests/test_claims_backend.py tests/test_task_rules.py
```

The tests migrate an isolated schema per case and drop only that schema.

| Acceptance area | Focused evidence |
|---|---|
| Schema readiness, standalone loading, three exercises, attributable events/status, reference resolution and shared identities | `test_supplied_references_and_three_scenario_replay` |
| Observation/knowledge history, late evidence, retraction, conflict window, freshness and tolerance boundaries | `test_dataset_policy_boundaries_and_bitemporal_retraction` |
| Equal/higher authority, source correction, operator resolution, task isolation, history and explicit rebuild | `test_operator_gates_exercise_task_and_rebuild_preserves_history` |
| Missing, invalid, unsupported and executable YAML; invalid conflict gate | `test_claims_backend.py`, `test_task_rules.py`, `test_conflict_gate_rejects_nonboolean_condition` |

Dataset vocabulary, roles, aliases and thresholds live in `data/ontology/`
and the supplied CSVs. The data importer is separate from the generic
claims, conflicts and task engines in `backend/app/`.

## Container build and smoke check

Build the image once; its frontend build stage runs the frontend typecheck and
production build before the backend runtime image is assembled. Then run the
deterministic disposable-PostgreSQL smoke check:

```sh
docker build -t ultrahack:local .
npm run smoke
```

The smoke check applies the empty infrastructure-only Alembic baseline, starts
the image, and verifies `/`, `/healthz`, and `/readyz`. It uses only local
container credentials and removes its containers and network on exit.

## Kubernetes deployment

See the [deployment runbook](deploy/README.md) for pull request validation,
GHCR releases, and automatic deployment through Argo CD.

## Frontend

`web/` contains the React and TypeScript application, Vite configuration,
Tailwind CSS theme, local fonts and shared UI components. The `@/` import alias
resolves to `web/src/`.

The home page requires Google sign-in through Supabase. After sign-in, the
workspace and the `#/design-system` reference are available. The gate controls
access through the browser UI. The demo assets are served as static files, and
the backend APIs use their own access rules.

Winter storm Aurel uses the same pinned projection from `/env/s1/api/facts`
for the Map, Reported facts, and the Dashboard and incident maps. Activity and
the incident logs use evidence from the projected fact keys. Vite proxies the
path to the shared read-only exercise API. Grid geometry is bundled with the
app. For a seeded local deployment, set `VITE_S1_FACTS_PATH=/api/facts` and
`VITE_S1_PROJECTION_ID` to the projection ID printed by the grid loader. Pass
the same values as build arguments for the combined Docker image.

For local UI testing without Google sign-in, set `VITE_DISABLE_AUTH=1` in
`web/.env.local` and start the Vite dev server on `http://127.0.0.1:5173/`.
Set it to `0` and restart Vite to test sign-in again. The flag only applies
to the Vite dev server on a loopback host. Vite preview and built releases
require sign-in.

For local sign-in, set `ULTRAHACK_SUPABASE_URL` and
`ULTRAHACK_SUPABASE_PUBLISHABLE_KEY` in the repository root's `.env` file.
Use the project URL and publishable key from a Supabase project with Google
enabled. In Supabase Auth Redirect URLs, add the exact workspace URL,
including the trailing slash. Vite uses `http://127.0.0.1:5173/` and Compose
serves the built app at `http://127.0.0.1:8080/`.

Compose reads these settings from `.env`. For Vite development, start FastAPI
from the repository root with the same file. Vite proxies the auth
configuration request to FastAPI.

```sh
uvicorn backend.app.main:app --host 127.0.0.1 --port 8080 --env-file .env
```

```sh
cd web
npm ci                # installs the npm workspace from the root lock file
npm run dev -- --strictPort  # http://127.0.0.1:5173/
npm run typecheck
npm run check:ds      # design system lint; run it before a push
npm run build
```

The design system lives in `web/src/`: tokens and theme in `index.css`,
components in `components/ui/`, the `cn` config and spacing helpers in `lib/`,
and the docs page and lint in `design-system/`. See `AGENTS.md` for the rules.

The Belgium basemap includes an offline coastline and country boundaries from
[Natural Earth 1:50m](https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson).
Production delivery packages the detailed OpenStreetMap tiles automatically.
To add detailed roads and waterways to a local checkout, install the `pmtiles` CLI and run these
commands from the repository root before starting Vite or building the app.
Serve the resulting file with HTTP range support.

```sh
mkdir -p web/public/tiles
pmtiles extract https://build.protomaps.com/20261208.pmtiles web/public/tiles/ultrahack.pmtiles --bbox=2.5,49.45,6.45,51.55 --maxzoom=10
```

The extract is Git-ignored. The app prefers a readable local extract. If
the extract is unavailable, the bundled basemap and map overlays still render.
