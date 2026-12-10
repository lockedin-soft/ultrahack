# Import coverage and S2/S3 continuation

**LOCK-62 decision: not ready to dispatch.** This reconciles the retained LOCK-34 handoff, not the current contents of the live database. No provider calls, import, or projection writes are authorized by this plan. [LOCK-36](https://multica.lockedin.software/lockedin-software/issues/LOCK-36) is the separate final cross-repo audit.

## Reconciliation at handoff

Corpus tree `653f0d129cd8ad86abb5ed47318ce78cf080a211`; release `0.62.1` (merge `8fc5413de5c6df68d4e5a482ccb747d6c7c0b0d0`), migration `0008_import_tool_arguments`; run `333e6e96-d722-46af-8c30-d07b377d1a71`, projection `cdc6824a-649e-40da-82fa-1d512f20d54e`.

| Scope | Files (parsed / reference / excluded) | Readable records | Eligible for extraction | Handoff receipts | Eligible without a reported receipt | Unavailable payload references |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S1, including shared files | 112 (103 / 5 / 4) | 569 | 561 | 561 | 0 | 2 |
| S2 | 107 (105 / 1 / 1) | 553 | 543 | 131 | 412 | 1 |
| S3 | 90 (88 / 1 / 1) | 527 | 513 | 0 | 513 | 2 |
| **Total** | **309 (296 / 7 / 6)** | **1,649** | **1,617** | **692** | **925** | **5** |

- The [LOCK-30 discovery register](https://multica.lockedin.software/lockedin-software/issues/LOCK-30) counts 106 S1 files and six shared files separately, and excludes two OS metadata files. The [LOCK-34 import manifest and QA attachments](https://multica.lockedin.software/lockedin-software/issues/LOCK-34#comment-01a25fc2-1d90-79c2-b5e8-9b3a6de6dbee) assign shared files to the first selected scenario and classify four READMEs and two OS metadata files as exclusions. Shared grid assets and scenario rosters are references. Of the 1,649 readable records, 32 system records (8 / 10 / 14) are not extraction inputs. The manifest is expected inventory, not a database export.
- The [LOCK-34 handoff](https://multica.lockedin.software/lockedin-software/issues/LOCK-34) reports 561 distinct S1 receipts, no S1 transport failures, and 36 reported versions across 16 fact keys. Its receipt buckets are 374 with accepted evidence and no rejection, 142 mixed, 17 all-rejected, and 28 empty. The last three buckets are not unprocessed records; an empty or mixed response is not proof of semantic coverage. Source-derived S1 recovery belongs to LOCK-59, not this continuation.
- The 131 S2 receipts are a reported count, not a verified list of reusable keys. The 412 S2 and 513 S3 receipt gaps are arithmetic against that handoff, not a record-level determination of unattempted vs. failed. Do not treat other projections, curated S2 replay fixtures, or earlier pilots as handoff receipts. The complete actual S2 provider capture compatible with the curated replay path is not established (LOCK-55).

### Known omissions, not unprocessed records

These are references inside supplied records. Keep the parent record, author/time and locator; do not make a new empty extraction record or count an absent payload as corroboration.

| Scenario | Source and locator | Missing payload |
| --- | --- | --- |
| S1 | `email/1658_EXERCISE_Notification_Elia_multiple_grid.eml`, `mime:1` | Notification form named in the mail; the supplied standalone 1656 form does not establish that it was the attachment. |
| S1 | `whatsapp/WhatsApp Chat - CC Sud terrain.txt`, `L6` | `sectionneur_220_givre.jpg` not in the export. |
| S2 | `email/0932_EXERCISE_Press_release_09_30_restoration.eml`, `mime:1` | Promised inline NL/FR copies; only EN is in this mail. The separate published FR document is not the inline copy. |
| S3 | `email/1145_EXERCISE_TLP_AMBER_Elia_incident_report_.eml`, `mime:1` | Referenced attachment not in the mail. |
| S3 | `whatsapp/WhatsApp Chat - CC Sud terrain.txt`, `L10` | `isolateurs_220_47.jpg` not in the export. |

### Recovered artifacts and missing evidence

Recovered the LOCK-30 discovery register and the LOCK-34 expected coverage manifest, read-only SQL recipe (`lock34-final-review.sql`), comparison (`lock34-compare.jq`) and handoff aggregates. Neither the recipe nor the manifest contains observed per-record receipts. The missing artifact is a read-only handoff receipt export or an owner-supplied equivalent. Also missing: the terminal CLI/usage ledger for the entire cutover (one request may have been in flight), confirmation of current config/extractor binding and protected import access, and separate paid-execution approval. The inspection account must not use a writer token or operational DB credentials for read-only access.

Ask the database owner for a minimally scoped export: run/projection/config/extractor IDs; per-file path, digest, disposition and record membership; for each receipt, scenario, record ID, source locator, full interpretation key, original run, terminal status, context IDs, raw-response-presence flag and charge/reservation. Include all retained attempts on the target projection, not only the handoff run: the existing review SQL can report `no_run_receipt` when the importer reused a receipt via GET without writing an attempt. Supply sanitized failure reasons and the final CLI report. Keep tokens, raw bodies and provider replies out of the PR. Only request authorized offline access to compatible saved responses for targeted semantic review; a response with no persisted receipt is not a cache hit.

## Proposed continuation (authorization required)

1. **Target and freeze.** Use the dedicated persistent non-production `ultrahack-import` PostgreSQL behind its protected `ultrahack-import` API in the `k3s-ansible` context, not production. Require the registered task-free config and same extractor as the retained receipts. Verify the migration, exact corpus, pinned implementation, route (`openai/gpt-5.4` / Azure ZDR, forced tool, no fallback), projection binding, reference set and single-writer window. If that combination would yield a different projection or interpretation key, stop and reconcile; a new version cannot be treated as a continuation of these receipts. Take a read-only S1 baseline of file membership, receipt/claim/fact-version IDs and historical reads before any approved execution.
2. **Build the worklist before dispatch.** Join all 1,056 eligible S2/S3 records to the export using scenario, path/digest, record ID and locator; require the full key computed by the pinned server request (projection, extractor version, current record and strictly earlier context in the prompt, plus attribution). Keep separate lists of exact terminal hits (`accepted` or `rejected_candidates`, including empty accepted responses), failures eligible for a separately approved retry, definite unattempted records, and unknown or mismatched keys. Terminal is a deduplication decision, not a quality pass. Classify ambiguous rows before signing the worklist; if the export shows a different count or scope, revise the plan and estimate before approval.
3. **Run only S2 and S3, retaining their full context.** Use the pinned `backend.import_conversations` client with repeated `--scenario` for `SYN-2027-S2` and `SYN-2027-S3`, `--dataset elia-exercise`, the verified config, and `--forced-tool` plus the explicitly approved `--budget-usd`. These are selection parameters, not authorization to run. The client inventories both scenarios before extraction, including earlier conversation records, and checks server reuse before each model dispatch. Do not trim source files to just the missing records (that changes context and keys), include S1, retry terminal rejections, or run concurrent/resplit imports to bypass the ceiling. At the handoff counts, if all 131 S2 receipts match and no newer evidence changes the ledger, expect 131 reuses and 925 inputs needing a terminal receipt (412 S2 + 513 S3). Expect 203 inventory rows (193 parsed, six reference, four excluded), including the six shared files under S2 in this S2/S3 run; compare shared paths and hashes across the handoff and continuation, not their assigned scenario. Expect 1,080 readable S2/S3 records, with 24 systems skipped and three unavailable payloads logged separately.
4. **Budget gate.** Authorized spend now: **$0**. Proposed single-run ceiling for explicit approval: **$10 USD total**, matching the configurable ceiling used for the LOCK-34 route; it is not inherited permission. The handoff S1 mean scales to about **$5.31** for 925 calls (`$3.220389 / 561 × 925`), not a quote or a guaranteed completion cost. Re-estimate on the exact pending worklist with current pinned-route prices and bounded output size; include retries and unresolved in-flight charges in the approved ledger, and lower the invocation budget by any pre-existing reservation the owner assigns to this continuation. Stop if the next maximum charge plus confirmed and reserved charges would exceed the ceiling, if the route cannot be bounded, or if a forced-tool charge is unconfirmed. Keep all receipts and mark the remainder incomplete; no automatic restart or fallback.

## Post-run checks (read-only)

- Capture the new CLI run ID, terminal report/exit code, unchanged projection ID and separate confirmed/reserved usage. Cross-check against `import_runs` and `import_extractions`; `import_runs.status = client` is not a completion signal. Reconcile cutover reservations before reporting final cost. A nonzero exit from persisted rejections is not the same as a transport failure or incomplete receipt coverage.
- Export per-file/path/hash and membership with the retained LOCK-34 SQL and compare to the manifest. For a continuation-only run, scope to S2/S3 plus shared files and rebase only the shared-file run assignment before running the comparator. Account for all 309 unique pinned paths across both runs. Check no missing, unexpected, unreadable or failed files; report each exception separately. Verify all five unavailable references remain accounted for without artificial payloads.
- Join the continuation inventory to canonical terminal receipts across both runs by full key. Do not count `no_run_receipt` as reuse without that match. Require distinct covered counts of S1 561, S2 543 and S3 513 for complete extraction coverage; classify terminal mixed/all-rejected/empty separately from missing/failed/ambiguous. Check no duplicate record membership, multiple successful rows per key, duplicate claims or duplicate fact versions for unchanged input. For repeat proof use offline saved-response replay or invariant checks, never a second paid invocation. Compare S1 IDs and as-of results to the baseline.
- Audit source-linked evidence: exact citations/locators and attribution; event/observation time, source availability and import time; no later data in earlier `valid_at`/`known_at` reads; scenario and projection isolation; planned work and draft/snapshot text do not become completed actions or new observations. Start with failed, empty, all-rejected and mixed outputs; inspect source-backed corrections, copied-vs-independent reports and grouping provenance. Confirm the ingest generated no operational tasks or outbound messages using task checks and action/egress logs (provider calls accounted for separately).
- Record per-record gaps and label an unresolved run incomplete. When a complete run exists, pass the immutable manifest, sanitized reconciliation, revisions/run IDs, ledger and read-only evidence to LOCK-36; do not make its final reference-fidelity judgment here.

## Read-only audit API

The backend enables `GET /api/import-runs/{run_id}/records` when configured
with a dedicated `ULTRAHACK_AUDIT_TOKEN`. Use that credential as a bearer token
on the private audit API.

```sh
curl -fsSG "$AUDIT_API_BASE/api/import-runs/333e6e96-d722-46af-8c30-d07b377d1a71/records" \
  -H "Authorization: Bearer $ULTRAHACK_AUDIT_TOKEN" \
  --data-urlencode scenario_id=SYN-2027-S1 \
  --data-urlencode outcome=all_rejected
```

- `all_rejected` returns receipts with rejected proposals and zero accepted ones.
- `empty_response` returns accepted receipts with zero stored proposals.
- Each result includes the source record, extraction receipt, stored native
  tool arguments when available, proposals and rejection reasons, and the
  original preceding records in order.
- Use `limit` to set the page size (default 10, maximum 50). Pass
  `next_after` from the response as `after` to fetch the next page. A null
  cursor means the page is the last one.

### Team sign-in with Google

1. Create a Google OAuth client of type **Web application**. Add
   `https://<project-ref>.supabase.co/auth/v1/callback` as its authorized
   redirect URL. Add `https://ultrahack.lockedin.software` as an allowed origin.
2. In Supabase Auth, enable Google with that client ID and secret. Add
   `https://ultrahack.lockedin.software/env/audit/login` to **Redirect URLs**.
   For a Google OAuth app in Testing, add the team to Google's test users.
3. Set `ULTRAHACK_SUPABASE_URL`, `ULTRAHACK_SUPABASE_PUBLISHABLE_KEY` and
   `ULTRAHACK_AUDIT_ALLOWED_EMAILS` to the hosted project URL, its publishable
   key, and a comma-separated list of team emails.

Open `/env/audit/login` and sign in with Google. The browser uses a PKCE
code exchange and sends the resulting bearer access token to the audit
endpoint. FastAPI checks the token with Supabase Auth and matches the
confirmed email to the audit allowlist. Service clients can still use
`ULTRAHACK_AUDIT_TOKEN`.

[Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
