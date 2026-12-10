# What each importer sends to the model

**Find your source below and read its row left to right.** Each row follows
one file through parsing, the model request, and the model's proposal.
Examples are shortened from the exercise. The Jabber proposal is illustrative.

## The two model input shapes

```mermaid
flowchart LR
    File["Source file"] --> Parser["Parser"]
    Parser --> Record["Record text, locator, time and metadata"]
    Record -->|Chat, call or briefing| Body["Text body + metadata"]
    Record -->|Email or other document| Lines["Numbered lines + metadata"]
    Body --> Model["Model proposes a cited result"]
    Lines --> Model
    Model --> API["API validates and stores the result"]
```

The parser saves a **record locator** so you can find the original text
again, such as `/messages/10` in Teams or `page:1` in a PDF. The model
gets the text and those fields together as JSON. When available, it also
gets earlier records from the same conversation and reference IDs mentioned
in the text.

**A model proposal is a suggested interpretation.** The API checks its
citation, asset, value, and time before it can become a reported grid fact.
Requests, forecasts, and snapshot statements can stay as evidence.

## Messages and speech

| Parser input | Parser output | Model input example | Model output example |
| --- | --- | --- | --- |
| **Teams JSON** | One message with ID, sender, timestamp, and a locator such as `/messages/10`. | `body`: “220.135 tripped 16:42, patrol on its way,” plus sender and time. | `220.135 → operating_status: out_of_service`. |
| **WhatsApp or Jabber TXT** | One message with sender, time, conversation, and a line locator. | WhatsApp `body`: “220.142 en service!” Jabber `body`: “Jabber room open. Teams/SharePoint/Pulse are down.” | WhatsApp proposes `220.142 → in_service`. Jabber could propose an outage report tied to that line. |
| **Call note TXT** | One note with caller, recipient, logger, call time, and summary line. | Full 19:25 note plus those fields. Line 8 says 220.142 is back and 220.143 is down. | Two status proposals and a request to correct the public statement, all citing line 8. |
| **Briefing transcript TXT** | One record per recognizable speaker turn, with the speaker and briefing or turn clock when present. Transcript availability stays unknown. | Turn text “All planned works are postponed,” plus the speaker and recorded turn clock when available. | A postponed-work report citing the turn. |
| **Email EML** | The plain-text body and its MIME locator, plus subject, sender, recipients, and date. | Numbered lines from `mime:1` report the loss of Arlon–Bastogne links 220.142 and 220.143. The email headers are metadata. | Two `out_of_service` proposals citing the email text. |

## Logs, snapshots, and broadcasts

| Parser input | Parser output | Model input example | Model output example |
| --- | --- | --- | --- |
| **Excel log XLSX** | One row with sheet, row and cell locators, visible or hidden state, and any available timestamp. Formula text and cached values are retained. | Text from row 20 of the Nevele sheet predicts one lane will reopen in about 40 minutes. Sheet and cell details travel with it. | `lane_reopening` with modality `forecast`. |
| **EEComm PDF** | One text record per page, with the snapshot filename and the time and author from its header when present. | `page:1`, time 17:55, plus numbered text and a labeled excerpt `p2`: “tranches 7+8 PREPARED (not activated).” | `span: p2`, `modality: planned`, `name: work_update`. Snapshot evidence stays out of the grid fact timeline. |
| **Social posts CSV** | One row with message text, account, platform, timestamp, and label. | `row:2` warns of strong winds on the coast and icing in the Ardennes. The account and platform are metadata. | `weather_warning` citing the post. |
| **SMS broadcast CSV** | One row with message text, sending system, audience, timestamp, and label. | `row:2` tells crisis staff on standby to report to their rooms. | `report_to_crisis_rooms` with modality `planned`. |

## Documents and notes

| Parser input | Parser output | Model input example | Model output example |
| --- | --- | --- | --- |
| **Word form or press release DOCX** | Document text from paragraphs and tables with source locators, plus any recognized date or draft marker. | A form’s numbered text reports an estimated peak shortfall of up to 700 MW. A press release reports wind farms stopped. | A load estimate proposal for the form, or a generation-outage report for the press release. Drafts stay as evidence. |
| **HTML press article** | Visible text with paragraph locators and title, outlet, and available publication or update time. | A paragraph reports a high-voltage line fell onto the E40 near Nevele. | A line-on-roadway report labeled `hearsay`. |
| **Whiteboard or synoptic notes TXT** | One text record with line locators and any recognized title, author, and time. Snapshot notes get a snapshot marker. | The Nevele note mentions a conductor on the E40. The wall-board snapshot says 220.142 is in and 220.143 is out. | An occurrence report can cite the Nevele note. The wall-board snapshot produces evidence only. |

## Inputs that skip the model

| Input | What happens |
| --- | --- |
| **Grid and roster CSVs, ontology YAML** | The reference loader registers asset IDs, aliases, contacts, and rules. The model can receive matching reference IDs when interpreting a source record. |
| **Grid GeoJSON** | The web build uses it for map geometry. It stays outside the model import. |
| **Prepared claims JSON** | The replay submits already-structured claims directly to the API. Example: `station:328 → incident_event: icing`. |

The importer logs unreadable inputs and unavailable payloads. Image-only
PDF pages need OCR outside this pipeline. See [source routing](../backend/import_dataset.py)
and the [model request builder](../backend/app/import_interpretation.py).
