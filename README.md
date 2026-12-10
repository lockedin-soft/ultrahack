# Ultrahack data import

**Start with [one S1 fact](#read-one-real-s1-fact).** The query shows what a
source reported about a circuit, when it reported it, and how to find the
supporting evidence.

## How a file becomes a fact

```mermaid
flowchart TD
    Files["Chats, email, spreadsheets and documents"] -->|1. Parse locally| Records["Source records: text, locator and timestamp"]
    Records -->|2. Register evidence| Store[("PostgreSQL: evidence, attempts and fact history")]
    Records -->|3. Send text and earlier context| Model["Pinned model via OpenRouter"]
    Model -->|Return proposals with citations| API["Ultrahack API"]
    References["Grid CSVs, contact rosters and profile"] -->|Supply asset IDs and rules| API
    API -->|4. Record what passed or failed validation| Store
    Store -->|5. Read reported facts| Read["GET /api/facts"]
```

1. **Parse the file.** The client splits it into messages, rows, pages or
   text passages. Each source record has a locator such as `mime:1` for an
   email part. [File readers](backend/import_dataset.py)
2. **Register the evidence.** The API saves the file hash, record text,
   locator and available timestamp. The run tracks missing attachments and
   unreadable files. Image-only pages need external OCR.
3. **Propose an interpretation.** The client asks the model for cited
   observations, plans or corrections. A dated record can include strictly
   earlier context from the same scenario, channel and conversation.
   [Import client](backend/import_conversations.py)
4. **Validate each proposal.** The API checks the citation, value type,
   timestamp and asset reference. A name must resolve to one asset before
   its report can update that asset. Plans and drafts stay as evidence.
   Rejected proposals keep their reasons. [Validation code](backend/app/import_evidence.py)
5. **Read the timeline.** An eligible report becomes a claim and contributes
   to a **projection**, the stored fact timeline. A correction can change
   the value a query returns while preserving the original report.
   [Claim projection](backend/app/claims.py)

## How one call note becomes two facts

**Call note → parser → model → API**

1. **Read the note.** The 19:25 call summary says line 220.142 was back in
   service at 18:48, line 220.143 was still down, and a public statement needed
   correcting. [Original call note](data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/calls/1925_call_CCC_to_CC_Sud.txt)
2. **Parse the header.** The parser saves the note and extracts the caller,
   recipient, logger, and call time.
3. **Send it to the model.** The model gets the text and those fields in JSON.
   It proposes two circuit statuses and one statement correction, all citing
   line 8.
4. **Save the result.** The API checks the citation and matches the circuit
   IDs. It publishes the two statuses to the fact timeline and keeps the
   requested correction as evidence. [220.142 is in service](https://ultrahack.lockedin.software/env/s1/api/claims/b3e3576b-af04-4fd0-a33b-8d542bea20cf) · [220.143 is out of service](https://ultrahack.lockedin.software/env/s1/api/claims/7164140c-4474-4b43-80aa-224c7fc360d5)

## Pick an environment

| Use | API base | Access |
| --- | --- | --- |
| Read the shared S1 fixture | `https://ultrahack.lockedin.software/env/s1` | Public, read-only |
| Test imports or write claims | `https://ultrahack.lockedin.software/env/sandbox` | Sandbox token and a separate PostgreSQL database |

Get the sandbox token through the team’s password manager. The sandbox
already has the `grid-v1` profile and reference data.

## Read one real S1 fact

Run this public query to read the status of circuit `243-328` at **19:46 UTC**
on the exercise timeline.

```sh
API_BASE=https://ultrahack.lockedin.software/env/s1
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

The **18:52** report is visible at **19:46**. Remove the `jq` filter to
see the claim ID, supporting evidence and any visible conflicts.

| Parameter | What it controls |
| --- | --- |
| `scenario_id` | Which exercise to read. Keep it set to `SYN-2027-S1` for the shared handoff. |
| `projection_id` | Which timeline to read. Use the ID printed by the import you want to inspect. |
| `valid_at` | The time in the exercise you want to inspect. Set it explicitly for the January 2027 fixture. |
| `known_at` | The latest time the API may use recorded evidence. Leave it unset to use the current time, or set it to replay what was recorded by a specific cutoff. |

`fact: null` means there is no projected value at those cutoffs. The
`reported` label tells you the value came from a source report. Access
instructions and coverage gaps live in [LOCK-34](https://multica.lockedin.software/lockedin-software/issues/LOCK-34).

## See what stays out of the timeline

| Proposal | What the import keeps |
| --- | --- |
| **Send a public appeal.** The S1 draft email at `mime:1` yielded three planned candidates. | Planned evidence linked to the email. No fact that the appeal was sent. [Source email](data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/email/1727_EXERCISE_Proposed_public_call_to_reduce_.eml) |
| **Use character 53 of a 52-character line.** The citation is outside the source text. | The candidate and its rejection reason. Valid candidates from the same record can still contribute evidence. |

## Run the local replay without model calls

The replay loads shared grid data and submits prepared claims. It exercises
the claim and fact APIs without parsing files or calling OpenRouter.

1. **Start the app and migrate a local database.**

   ```sh
   docker compose build app
   docker compose up -d --wait db
   docker compose run --rm app alembic upgrade head
   docker compose up -d app
   curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:8080/readyz
   ```

   Continue when `/readyz` reports `ready`. Keep the demo on a trusted
   network. The general claims and facts endpoints have no application
   authentication.

2. **Load the grid and prepared claims.**

   ```sh
   docker compose run --rm -v "$PWD/data:/app/data:ro" app python -m backend.grid_dataset
   curl -fsS http://127.0.0.1:8080/api/claims \
     -H 'content-type: application/json' \
     --data-binary @data/ontology/scenario-claims.json
   ```

   The loader registers station and circuit IDs, aliases, contact rosters
   and the rules in the profile. [Grid profile](data/ontology/grid-v1.yaml)

3. **Read the icing report for Bastogne 220 kV.**

   ```sh
   curl -fsSG http://127.0.0.1:8080/api/facts \
     --data-urlencode 'fact_key=station:328.incident_event' \
     --data-urlencode 'scenario_id=SYN-2027-S1' \
     --data-urlencode 'valid_at=2027-01-19T23:59:59Z' \
     --data-urlencode 'known_at=2027-01-19T23:59:59Z'
   ```

   Expect `fact.value` to be `icing` on a fresh replay. If the database has
   several S1 projections, add the `projection_id` returned by claim
   submission. [Prepared claim](data/ontology/scenario-claims.json) · [Source email](data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/email/1636_EXERCISE_Request_heat_guns_substation_Ba.eml)

## Import the source files with a model

**Use the shared sandbox to skip local setup.** Set `ULTRAHACK_IMPORT_TOKEN`
to the sandbox token, configure the model variables in step 2, and use
`--api-url https://ultrahack.lockedin.software/env/sandbox` in step 3.

1. **Start the token-protected API.** Load the grid first using the local
   replay's loader command. Export `ULTRAHACK_IMPORT_TOKEN` in the server
   shell and pass it to the app.

   ```sh
   docker compose stop app
   docker compose run --rm --service-ports -e ULTRAHACK_IMPORT_TOKEN app
   ```

2. **Configure the client.** In another shell, set the same
   `ULTRAHACK_IMPORT_TOKEN`. Set `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`
   and `OPENROUTER_PROVIDER` on the client. Use an approved model and exact
   provider endpoint. Install `requirements.txt` with Python 3.12+.

3. **Import S1 from the repo root.** This makes paid model calls. The default
   cap is `--budget-usd 1`. Set an authorized cap if the run needs more.

   ```sh
   python -m backend.import_conversations \
     --api-url http://127.0.0.1:8080 \
     --dataset elia-exercise \
     --scenario SYN-2027-S1 \
     --config-version grid-v1
   ```

   The importer reads the scenario files on the client. Repeat `--scenario`
   to include another exercise. Use `--forced-tool` for native proposals
   on a supported GPT-5.4 or GPT-5.4 mini Azure zero-data-retention route.
   [Dataset layout](data/1_dataset_for_teams/README.md)

4. **Check the summary.** Save the run ID, projection ID, cost and completeness
   status. An incomplete run keeps the evidence it already wrote. Inspect
   missing files and rejected candidates before assuming an empty fact means
   the source contained no report.

## Find a missing fact

| Check | Where to look |
| --- | --- |
| Was the file read? | `import_run_sources` holds the file disposition and read errors. |
| Which text did the model see? | `import_records` holds the text, locator and source clock. |
| Did the model return anything? | `import_extractions` holds attempts and errors. |
| Why was a proposal kept or rejected? | `import_candidates` holds citations, rejection reasons and any projected claim ID. |
| Was the report copied or corrected? | Check [grouping](backend/app/import_grouping.py) and [conflict policy](backend/app/conflicts.py). |

**First check for an empty read:** confirm the scenario, projection and
`valid_at` match the report you are looking for.
