# LOCK-60 — Offline Decision Scorer evaluation on S1

**Recommendation: no change to the import.** A second source-grounding check has a real error to catch, but its accuracy and operating cost are unmeasured. If an evaluation is authorized, test it as a review-only flag; never let a score reject a claim or change the projection.

## Sample and results

Four saved reported claims from the [S1 handoff](https://multica.lockedin.software/lockedin-software/issues/LOCK-34) (`SYN-2027-S1`, projection `cdc6824a-649e-40da-82fa-1d512f20d54e`, release `0.62.1`) and one saved evidence-only candidate from the LOCK-34 v6 offline replay. Original source: [pinned S1 corpus](https://github.com/lockedin-soft/ultrahack/tree/8fc5413de5c6df68d4e5a482ccb747d6c7c0b0d0/data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing), corpus tree `653f0d129cd8ad86abb5ed47318ce78cf080a211`. Times below are message-local (UTC+01). The source label answers whether the **cited passage** supports this claim, not whether the claim later becomes true. Only the Decisions provider can supply a scorer result; the last column records the expected answer to its support question, not a model prediction.

| Saved claim or candidate | Exact source locator and evidence | Ultrahack rules (observed) | Source label / expected scorer support |
| --- | --- | --- | --- |
| `41e9bc40-af57-4e4b-ba5f-21c6533dafeb`: Balen-Noord `incident_event=service_interruption` (observed) | `teams/General.json`, `/messages/24`, `180037170000025`, 16:15. “SOC: camera at Balen-Noord shows no intrusion, damage seems weather-related only.” | Published as `reported`. | **Unsupported.** No loss of supply was reported here. “No” negates intrusion, not electrical state; later outage evidence does not repair this citation. |
| `4c2793a6-5d90-4182-9243-002f83416470`: Balen-Noord `operating_status=out_of_service` (asserted) | `teams/General.json`, `/messages/26`, `180037230000027`, 16:25. “!150.158 ook uit -> Balen-Noord spanningsloos. Fluvius meldt MS-posten Mol, Balen, Dessel zonder spanning.” | Published as `reported`. | **Supported.** The station is explicitly reported de-energized, with downstream loss of supply. |
| `dbe96bc3-afd7-4683-9cca-9adbfa21b566`: circuit `150.158` `operating_status=out_of_service` (asserted) | Same `/messages/26` report. | Published as `reported`. | **Supported.** “150.158 ook uit” reports this circuit out. This is a separate claim, not a separate source. |
| LOCK-34 replay `b467b626d0ba4cbc385d3600db44b6d641cfdfdff3a968fb3c02121f369a87c8`, ordinal `0`: `planned` / `proposed_communication` | `email/1727_EXERCISE_Proposed_public_call_to_reduce_.eml`, `mime:1`, extracted line 3. “Proposed text (NL/FR/EN):” introduces the EN request to limit electricity use. | Retained as planned evidence; no projected claim. | **Supported as a plan only.** Neither publication of the drafted appeal nor activated load shedding is established. Do not flag the plan merely because it was not carried out. |
| `8efaeb2d-33a7-4ac1-b6f0-bcf0aa9179eb`: circuit `150.158` `operating_status=in_service` (observed) | `teams/General.json`, `/messages/52`, 18:53. “150.158 terug in dienst, Balen-Noord onder spanning.” | Published as `reported`. | **Supported as completed restoration.** Unlike proposed action, this is a report of what already happened; it cannot establish anything about publication of the separate appeal. |

| Metric on this sample | Ultrahack rules | Axiom Decision Scorer |
| --- | --- | --- |
| Unsupported items caught | **0/1**; the camera claim passed | Not measured; the camera claim is the target for an incremental catch |
| Supported items incorrectly flagged or rejected | **0/4**; includes one plan correctly kept out of facts | Not measured; all four are controls |
| Incremental provider cost and latency | No scorer call in this baseline | Not measured: LOCK-60 authorizes no paid call, and no saved Decisions response for these inputs was available. This evaluation made zero provider calls. |

## What the scorer would add

Ultrahack's `backend/app/import_interpretation.py::interpret` checks the citation, known subject, configured enum, time and modality before projection. For an enum, type validity does not establish that the cited text expresses the value. The camera report clears the structural checks without expressing an interruption. A blanket negation or weather-keyword rule would also confuse what the sentence actually negates or describes. The proposed email already has a deterministic draft-wording guard; the scorer need not replace it.

At [reference revision `805d342`](https://github.com/lockedin-soft/lockedin-ontology/blob/805d342c66daa039ef867ea07271953fbcaa2396/axiom/ingestion/scorer.py), policy `s4` asks whether the cited new evidence supports the whole draft after validation, plus separate questions for modality and fields such as the enum value. It calls `client.decisions.create(model="gemini-decision-1", api_version="v1beta", ...)`. Neither reading the prompt nor hand-labeling these cases demonstrates that the model answers them correctly. The reference reports `dropped` when support is below `0.5`; that behavior is out of scope here. A timeout or malformed response is unscored, not a decision on the claim.

## Reproduction and decision gate

- Read the four saved IDs through the handoff's `GET /api/claims/{id}`. Verify scenario/projection, citation ranges and reported projection via `GET /api/facts` scoped to S1 just after each report. Match each quote against its own Teams record, without later context.
- The plan control uses candidate zero from the retained LOCK-34 v6 tool arguments for the record ID above, and the matching `native-v6-full-offline.json` receipt. Replay the candidate through document validation and `interpret` against the original MIME body, with no import or database writes.
- If approved, run the same source/claim pairs through the pinned policy and log returned flags, abstentions, request count, provider charge and per-batch added wall time. Compare incremental catches and false flags with the manual source labels; report counts by both claim and source. Expand beyond these selected examples before considering review-queue use. No automatic rejection or live rollout.
