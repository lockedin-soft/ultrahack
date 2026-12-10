# Extraction validation

Use the importer, FastAPI and PostgreSQL on a disposable local target. Read the
supplied archive and `data/1_dataset_for_teams/` in place. Put labels, fixture
copies, captures and reports outside the original dataset directory.

## Offline baseline

From the repository root, activate the project virtual environment, install
the requirements plus `pytest` and `httpx`, and point `DATABASE_URL` at a
disposable PostgreSQL instance. The tests create and migrate their own schemas.
Use a private report directory and a new filename on each run.

```sh
umask 077
export ULTRAHACK_OFFLINE_REPORT="$VALIDATION_DIR/offline-corpus.json"
python -m pytest -q
```

Record the checkout SHA, migration, corpus revision and tree, ontology version,
test output and report. The native replay suite exercises the upgrade from
the deployed `0008_import_tool_arguments` with stored tool arguments and an
explicit retraction retained through `0009_replay_retractions`. Keep the
fresh and upgrade results with the same baseline.

The empty deterministic provider accounts for every eligible input through the
real readers, evidence registration, tool preparation and receipt storage. The
all-scenario run assigns the six shared paths to S1.

| Scope | Files | Readable records | Eligible | System records | Missing payloads |
| --- | ---: | ---: | ---: | ---: | ---: |
| S1 with shared paths | 112 | 569 | 561 | 8 | 2 |
| S2 | 107 | 553 | 543 | 10 | 1 |
| S3 | 90 | 527 | 513 | 14 | 2 |
| Total | 309 | 1,649 | 1,617 | 32 | 5 |

Reconcile 296 parsed, seven reference and six excluded files, with no
unexplained drops. Preserve the parent records for the five missing payloads.
The [coverage register and handoff reconciliation](import-coverage.md) describe
the source omissions and their locations.

## Reviewed controls and mismatch diagnosis

Use the [draft labels](../tests/reviewed-extraction-cases.json) and
`tests/test_reviewed_controls.py`. The current suite has eight cases per
scenario, six for iteration and two held out. The 44 source spans define 45
proposal expectations (12 projecting, 26 evidence-only and seven absent) and 19
exact fact checkpoints. Keep related reports and corrections together. Resolve
disputed interpretations with the reviewer when the decision changes a fact or
pass result.

For each mismatch, record the case ID, parsed source and locator, prepared
request, unchanged response, validator outcome, stored claim and fact read with
both `valid_at` and `known_at`. Where an unchanged compatible capture exists,
replay it first. Run a hand-authored control through the same endpoint and
schema. A correct control that fails identifies a pipeline defect. When a
correct control passes and the prepared request carries sufficient evidence and
context, trace a differing response to provider output. Keep unresolved cases
open and retain one regression per fix.

The offline gate requires passing positive and negative controls across S1–S3,
including hidden rows, unknown time, ambiguous assets, repeated snapshots,
independent disagreement, corrections, retractions and scenario isolation.
Require no unsupported fact, wrong-asset update, temporal or cross-scenario
leak, false corroboration or lost explicit retraction. Verify stored claims,
citations and historical reads on clean replay. An unchanged repeat must add
zero claim or fact versions. Simulated failures and budget stops must remain
visible.

Keep these source interpretations explicit in the results:

- **S1-03** retains the hidden workbook row and an exact D11 value citation.
  CC-Sud is the crisis cell listed in the row. The row supplies no person
  attribution and no dated observation.
- **S2-01** isolates the later plan and confirmed restoration. The separately
  attributed initial assertion and the subsequent failed attempt need to be
  scored as independent reports if evaluated together.
- **S3-04** retains the reported `11:18` while the message clock is `11:14`
  local time. No timestamp or operational fact follows from that conflict.

Score candidate precision as matched raw proposals divided by proposals in the
reviewed scope, and recall as matched expected positive proposals divided by
the number of expected positives. Match one-to-one on source, attribution,
asset, value and unit, modality and time basis as applicable. Report raw counts
for matches, unsupported candidates and missed expectations. Score exact
fact values, absences and citations separately at each labeled cutoff. Report
iteration and held-out denominators and unresolved cases. Provider precision
and recall remain unmeasured until an unchanged live capture is scored.

## Full S2 offline rehearsal

Run the optional PostgreSQL rehearsal to exercise capture, a clean replay and
an unchanged repeat across the full pinned S2 inventory. The deterministic
provider submits the Brussels-Sud plan and restoration controls plus one
deliberately rejected proposal, and makes no network requests.

```sh
umask 077
ULTRAHACK_S2_REHEARSAL="$VALIDATION_DIR/s2-rehearsal" \
  python -m pytest -q tests/test_s2_rehearsal.py
```

The rehearsal directory must be new or empty. It receives the capture, both
run reports, the repeat report and the reconciliation summary.

## Private live S2 after the offline gate

Obtain explicit approval for one pinned run, its private target, exact route
and spend ceiling. The separate deployment continuation has its own approval
and ledger. The importer checks current prices and limits against the approved
ceiling before dispatch. Historical spend can inform the ceiling but cannot
guarantee that all 543 attempts fit.

Prepare two fresh local databases with the same code, migration and registered
ontology and reference data (`python -m backend.grid_dataset`). Start a
loopback API for each and verify `/readyz`. Use the LOCK-30 manifest and first
reconcile the entire pinned corpus offline. The successful full-corpus JSON
report above can serve as `LOCK30_MANIFEST`: it preserves the pinned revision,
tree and complete verified path and digest map. Configure the import bearer
token for both API and client. Configure provider credentials on the live client only.
For the pinned full-model route use `openai/gpt-5.4`, `azure` and the verified
completion token limit. Record the full model/version identity and approved
limit in the run log.

```sh
OPENROUTER_MODEL=openai/gpt-5.4 OPENROUTER_PROVIDER=azure \
OPENROUTER_MAX_OUTPUT_TOKENS="$APPROVED_MAX_OUTPUT_TOKENS" \
python -m backend.import_conversations --api-url "$LIVE_API_URL" \
  --dataset elia-exercise --scenario SYN-2027-S2 --config-version grid-v1 \
  --forced-tool --manifest "$LOCK30_MANIFEST" --budget-usd "$APPROVED_BUDGET_USD" \
  --save-responses "$VALIDATION_DIR/s2-responses.jsonl" \
  --report "$VALIDATION_DIR/s2-live.json"
```

Stop on a budget or provider stop. Keep the capture, terminal CLI report and
exit status together with a read-only PostgreSQL receipt and charge export.
Reconcile all 113 files including six shared paths (105 parsed, five reference
and three excluded), 553 readable records and 543 eligible records. Verify the
10 system exclusions, one missing payload, 543 matching raw attempts and
terminal receipts, and zero cache reuses on the fresh target. Count rejected and
empty responses separately from failed or unattempted records. The v4 capture
preserves the pinned model and route, exact prepared messages and tool schema,
raw native arguments, terminal outcome and recorded charge information.
Reconcile per-attempt spend and reservations with PostgreSQL. If the run
requires full provider envelopes, establish private envelope capture before
dispatch.

For the receipt export, execute the following with a bound `run_id` in a
read-only transaction on the private database. Group rows by extraction ID
when counting attempts because a receipt can have multiple candidates.

```sql
SELECT r.id AS record_id, r.scenario_id, r.path, r.sha256, r.locator,
       e.id AS extraction_id, e.interpretation_key, e.context_ids, e.status, e.error,
       e.tool_arguments, e.response_output, e.max_charge_usd, e.charged_usd,
       c.ordinal, c.candidate_json, c.interpretation, c.rejection, c.claim_id
FROM import_extractions e
JOIN import_records r ON r.id = e.record_id
LEFT JOIN import_candidates c ON c.extraction_id = e.id
WHERE e.run_id = :run_id
ORDER BY r.path, r.locator, c.ordinal
```

With provider credentials unset and provider network access disabled, replay
the capture against the second API using the same importer revision, corpus
and profile.

```sh
python -m backend.import_conversations --api-url "$REPLAY_API_URL" \
  --dataset elia-exercise --scenario SYN-2027-S2 --config-version grid-v1 \
  --manifest "$LOCK30_MANIFEST" --replay-responses "$VALIDATION_DIR/s2-responses.jsonl" \
  --report "$VALIDATION_DIR/s2-replay.json"
```

Reconcile the capture and reports before scoring. A validator rejection can
leave the CLI status incomplete while every eligible record has a terminal
receipt. The reconciliation distinguishes this from missing or failed attempts.
Use the verified full-corpus report to check record membership and the approved
values to check model identity and budget.

```sh
expected_model_version="forced-evidence-v7:openrouter:openai/gpt-5.4@azure:max-tokens=${APPROVED_MAX_OUTPUT_TOKENS}"
python -m backend.reconcile_import_replay --manifest "$LOCK30_MANIFEST" \
  --baseline-report "$ULTRAHACK_OFFLINE_REPORT" \
  --expected-model-version "$expected_model_version" --approved-budget-usd "$APPROVED_BUDGET_USD" \
  --live-report "$VALIDATION_DIR/s2-live.json" \
  --replay-report "$VALIDATION_DIR/s2-replay.json" \
  --capture "$VALIDATION_DIR/s2-responses.jsonl"
```

Compare persisted claims, citations and fact history at the same exercise
cutoffs and equivalent knowledge cutoffs relative to each import. Use the
winning `fact.claim_id` to select the citation from the returned evidence.
Repeat the offline replay and check that claim and fact-version counts stay
unchanged.

Prepare a private scorecard from the original capture after reconciliation.
The packet joins the eight reviewed cases to their prepared requests and raw
proposals by source identity. It contains 12 positive proposal expectations,
one absence check and six fact checkpoints.

```sh
umask 077
set -C
python -m backend.prepare_s2_scorecard --capture "$VALIDATION_DIR/s2-responses.jsonl" \
  --run-report "$VALIDATION_DIR/s2-live.json" --output "$VALIDATION_DIR/s2-scorecard.json"
python -m backend.score_s2 "$VALIDATION_DIR/s2-scorecard.json" > "$VALIDATION_DIR/s2-review.json"
```

Record a verdict and a source-based reason for each review row. For each raw
proposal unit, use `matched`, `wrong`, `unsupported`, `duplicate` or
`out_of_scope`. A match names exactly one positive expectation from that source
record. Assess an occurrence and its nested observations individually. Join the
current `record_id` to the private receipt export to examine validator outcomes
separately. Stored ordinals can differ because of nested observations and server
fallbacks. Keep supported claims from outside the adjudicated spans out of the
denominator. For the missing-translation check, claims grounded in the available
English text are outside the absence expectation.

For each absence and fact checkpoint, use `pass` or `fail` once reviewed and
record the citation or query evidence in the reason. An absence failure lists
the corresponding raw `unit_ids`; a passing absence has an empty list. Leave
disputes unresolved until adjudicated. The scoring command requires every decision and
reports
precision and recall as counts by split, with separate absence and fact results.

```sh
python -m backend.score_s2 "$VALIDATION_DIR/s2-scorecard.json" --review "$VALIDATION_DIR/s2-review.json"
```

Keep each fixture `valid_at` fixed. Map its before/after `known_at` to just
before or after the import being scored. At Brussels-Sud, the plan at
`/messages/27` contributes no restoration. The report at `/messages/36`
supports the restored state from 08:41:00Z on 11 February 2027, with observation
time 08:40:00Z. If the full stream contains a separate contribution from the
earlier assertion at `/messages/24`, score that and the failed-attempt report
at `/messages/25` separately from the isolated plan-to-restoration fixture.

- **LOCK-46** needs integrated deterministic fixture and clean replay evidence.
- **LOCK-55** needs complete actual-provider capture and clean replay of the
  chosen scenario, with the receipt reconciliation and scoring linked.
- **LOCK-36** waits for full three-scenario evidence. The original deployed
  S2/S3 continuation still needs the owner's full-key receipt export, terminal
  spend ledger and fresh authorization. See the [continuation plan](import-coverage.md).
