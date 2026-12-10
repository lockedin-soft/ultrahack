# Ultrahack

Ultrahack imports synthetic electricity-grid incident records. It keeps the
original evidence and builds a timeline of what sources reported about each
asset. A fact read can tell you which report supports a value and when that
report became visible.

## From files to facts

```mermaid
flowchart TD
    References["Grid CSVs, contact rosters and profile"] -->|Load lookup tables and rules| Validate
    Files["Chats, email, spreadsheets and documents"] -->|Parse files locally| Records["Source records with text, locators and timestamps"]
    Records -->|Register evidence| Store[("PostgreSQL: evidence, attempts and fact history")]
    Records -->|Send text and strictly earlier context| Model["Pinned model via OpenRouter"]
    Model -->|Return proposals with citations| Validate["Ultrahack API validates and resolves proposals"]
    Validate -->|Keep plans, copies and rejection reasons| Store
    Validate -->|Project eligible observations| Facts["Versioned reported facts"]
    Facts -->|Persist fact history| Store
    Store -->|Read by scenario, projection and time| Read["GET /api/facts"]
```

1. **Load the shared grid.** [The grid loader](backend/grid_dataset.py) reads
   station and circuit CSVs, contact rosters and the [grid profile](data/ontology/grid-v1.yaml).
   The profile defines properties such as `operating_status`, and the
   reference data maps names to stable IDs such as `station:328`. Ambiguous
   names remain in the evidence without updating an asset.
2. **Register the source records.** [The importer](backend/import_conversations.py)
   walks the selected [scenario folders](data/1_dataset_for_teams/README.md)
   and uses [format-specific readers](backend/import_dataset.py) to split files
   into messages, rows, pages or text passages. The API records each file's hash
   and disposition, then stores the recovered text with locators and source
   timestamps. Missing attachments and unreadable content are tracked in the
   run. Image-only pages require OCR outside this pipeline.
3. **Propose what the records say.** The client asks the API for extraction
   inputs and sends them to OpenRouter. A dated record can include strictly
   earlier records from the same scenario, channel and conversation. The
   model proposes values, events, plans or corrections with citations.
4. **Validate and project.** [The backend](backend/app/import_evidence.py) checks
   citations, types, timestamps and references. It stores rejected proposals
   with their reasons. Plans, drafts and identifiable copies can remain
   evidence without becoming new observations. Eligible observations become
   normalized claims and feed a **projection**, a versioned view of reported
   facts. Corrections can change what a read returns while leaving the earlier
   report inspectable. The scenario import uses a profile without task rules.
5. **Read the timeline.** Query a fact by key, scenario and projection. A
   value labeled `reported` represents a source's report. The API returns
   `fact: null` when there is no projected value at the requested cutoffs.
   The response also includes visible evidence and conflicts.

The read API has two clocks. `valid_at` is the point in the exercise for
which you want a fact. `known_at` limits the evidence to what Ultrahack had
recorded by then. Use an explicit `valid_at` for the January 2027 fixture data.
For live imports, use a `known_at` at or after ingestion. Pin the
`projection_id` from the import summary when comparing runs or building a
reproducible UI view.

### Examples from the winter storm (S1)

**A proposed announcement stays as evidence.** The importer reads the
[proposed public appeal email](data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/email/1727_EXERCISE_Proposed_public_call_to_reduce_.eml)
as a text record at locator `mime:1`. The S1 run kept three planned candidates
from that record. The draft stays traceable to the email, and it creates no
fact that the appeal was sent.

**A report can become a fact.** The S1 import has an operating status for
circuit `243-328`. On the shared import environment, read it at 19:46 UTC in
exercise time using the projection from [LOCK-34](https://multica.lockedin.software/lockedin-software/issues/LOCK-34).

```sh
API_BASE=http://ultrahack-import.ultrahack-import.svc.cluster.local # From Firebat
curl -fsSG "$API_BASE/api/facts" \
  --data-urlencode 'fact_key=circuit:243-328.operating_status' \
  --data-urlencode 'scenario_id=SYN-2027-S1' \
  --data-urlencode 'projection_id=cdc6824a-649e-40da-82fa-1d512f20d54e' \
  --data-urlencode 'valid_at=2027-01-19T19:46:00Z' |
  jq '{fact_key, fact: (.fact | {value, label, observed_at})}'
```

```json
{
  "fact_key": "circuit:243-328.operating_status",
  "fact": {
    "value": "in_service",
    "label": "reported",
    "observed_at": "2027-01-19T18:52:00Z"
  }
}
```

The query asks for the state at **19:46** and returns a report observed at
**18:52**. The full response includes the claim and supporting evidence.
If you set `known_at` before the import, that projection has no recorded
report to return.

**A bad citation is rejected.** For example, when a proposal points at
character 53 of a 52-character line, the validator cannot locate the value.
The attempt stays inspectable with a rejection reason and creates no claim.
Other valid proposals from the same record can still contribute evidence.

## Try it locally

Build the app and migrate a local PostgreSQL database. The commands below
use Docker Compose and run from the repository root.

```sh
docker compose build app
docker compose up -d --wait db
docker compose run --rm app alembic upgrade head
docker compose up -d app
curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:8080/readyz
```

Keep the demo on a trusted network. Source-import endpoints require a bearer
token. The general claims and facts endpoints have no application authentication.

### Read a fact without a model call

Load the grid and [prepared demo claims](data/ontology/scenario-claims.json)
into the local database. This path starts at normalized claims and lets you
check projection and read behavior without running extraction. The loader
needs the checked-out data mounted into its container.

```sh
docker compose run --rm -v "$PWD/data:/app/data:ro" app python -m backend.grid_dataset

curl -fsS http://127.0.0.1:8080/api/claims \
  -H 'content-type: application/json' \
  --data-binary @data/ontology/scenario-claims.json

curl -fsSG http://127.0.0.1:8080/api/facts \
  --data-urlencode 'fact_key=station:328.incident_event' \
  --data-urlencode 'scenario_id=SYN-2027-S1' \
  --data-urlencode 'valid_at=2027-01-19T23:59:59Z' \
  --data-urlencode 'known_at=2027-01-19T23:59:59Z'
```

The prepared S1 claim links `station:328.incident_event = icing` to an
[email about frozen disconnectors](data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/email/1636_EXERCISE_Request_heat_guns_substation_Ba.eml).
Use the claim’s `projection_id` from the submission response if your
database also has another projection for S1.

### Import the source files

Load the grid first. Set the same `ULTRAHACK_IMPORT_TOKEN` on the API and
the import client. For local Compose, stop the app service and run it with
the token inherited from your shell.

```sh
docker compose stop app
docker compose run --rm --service-ports -e ULTRAHACK_IMPORT_TOKEN app
```

In another shell, set the token and the client-only variables
`OPENROUTER_API_KEY`, `OPENROUTER_MODEL` and `OPENROUTER_PROVIDER`. Choose an
approved model and its exact provider endpoint. Use Python 3.12 or later
with `requirements.txt` installed and run from the checkout.

```sh
python -m backend.import_conversations \
  --api-url http://127.0.0.1:8080 \
  --dataset elia-exercise \
  --scenario SYN-2027-S1 \
  --config-version grid-v1
```

The client performs paid calls and submits results over HTTP. Its default
cap is `--budget-usd 1`. Set an authorized cap for the run. The optional
`--forced-tool` mode uses native tool proposals on the supported GPT-5.4
or GPT-5.4 mini Azure zero-data-retention route. Repeat `--scenario` to
explicitly select additional scenarios. The summary includes a run ID, projection ID, cost and completeness status.
If it stops partway through, evidence already written is kept.

The team’s handed-off test dataset is **S1**. See [LOCK-34](https://multica.lockedin.software/lockedin-software/issues/LOCK-34)
for the shared environment, pinned projection, verified read and coverage
gaps. Scope reads to S1 when using that projection.

## Where to look next

| Question | Start here |
| --- | --- |
| What did the importer keep or reject? | `import_run_sources` tracks files. `import_records` stores source text and locators. `import_extractions` tracks attempts. `import_candidates` stores citations, rejection reasons and links to projected claims. |
| How are conflicts and corrections handled? | [Claim projection](backend/app/claims.py), [conflict policy](backend/app/conflicts.py) and [the backend tests](tests/test_claims_backend.py). |
| How are copies and related reports linked? | [Grouping and report origins](backend/app/import_grouping.py) and [import tests](tests/test_conversational_import.py). |
