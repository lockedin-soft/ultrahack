# Ultrahack

Crisis response intelligence workspace with a standalone backend and
infrastructure foundation. The backend and frontend ship together in one
container image; no authentication, business schema, seed data, or external
integrations are included.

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
  python -m pytest -q tests/test_claims_backend.py tests/test_task_rules.py
```

The tests migrate an isolated schema per case and drop only that schema.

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

The initial workspace is an empty state without connected incident sources,
authentication or outbound integrations.
