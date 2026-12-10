# Import examples by data type

**Start with a [call note](#call-note-txt) or an [EEComm snapshot](#eecomm-pdf).**
Each example shows what the parser reads, what it keeps, what the model
sees, and what the model proposes. Examples are shortened from the exercise.
The Jabber proposal is illustrative.

## Messages and speech

### Call note (.txt)

1. **Parser input** — A 19:25 phone note. Line 8 says 220.142 is back since 18:48, 220.143 is down, and the 19:00 statement needs correcting.
2. **Parser output** — One note at `L1-L8` with caller Camille, recipient Julien, logger Jolien, and call time 19:25 Brussels time.
3. **Model input** — The full note as text, plus those fields in JSON.
4. **Model output** — `220.142 → in_service since 18:48`, `220.143 → out_of_service`, and `correction_needed`, all citing line 8. The API saves two statuses and keeps the correction request as evidence.

### Teams (.json)

1. **Parser input** — A message in the export says “220.135: tripped 16:42, patrol on its way.”
2. **Parser output** — One record at `/messages/10` with message ID, sender, and message time 16:47.
3. **Model input** — The message text, its metadata, and earlier messages from that conversation when available.
4. **Model output** — One proposal sets `220.135 → out_of_service` and cites the message.

### WhatsApp (.txt)

1. **Parser input** — A chat entry at 18:49 reads “220.142 en service! Merci à tous.”
2. **Parser output** — One message at `L18` with sender, time, and conversation.
3. **Model input** — The message body and those fields, plus any supplied earlier messages.
4. **Model output** — `220.142 → in_service`, with `observed` as the proposed classification.

### Jabber (.txt)

1. **Parser input** — An S3 chat entry says “Jabber room open. Teams/SharePoint/Pulse are down.”
2. **Parser output** — One message at `L2` with sender, room, and timestamp.
3. **Model input** — The message body and those fields, plus any supplied earlier messages.
4. **Example model output** — An outage report citing the line. This example shows what the model could propose.

### Briefing transcript (.txt)

1. **Parser input** — A speaker says “All planned works are postponed.”
2. **Parser output** — A turn at `L7` with speaker and briefing or turn times when available. The time the transcript became available is unknown.
3. **Model input** — The turn as text, plus its speaker and time fields.
4. **Model output** — A `planned_works_postponed` report citing that turn.

### Email (.eml)

1. **Parser input** — An email reports the loss of Arlon–Bastogne links 220.142 and 220.143.
2. **Parser output** — The plain-text body at `mime:1` with sender, recipients, subject, and email date.
3. **Model input** — Numbered lines from the body, plus the header fields in metadata.
4. **Model output** — Two `out_of_service` proposals citing the same email passage.

## Logs, snapshots, and broadcasts

### EEComm (.pdf)

1. **Parser input** — The 17:55 snapshot says “tranches 7+8 PREPARED (not activated).”
2. **Parser output** — Text from `page:1` with the snapshot filename, time, and listed author.
3. **Model input** — Numbered text lines and labeled excerpts. Excerpt `p2` contains that phrase across two lines. The model sees extracted text and metadata.
4. **Model output** — `span: p2`, `kind: work`, `modality: planned`, `name: work_update`. The API keeps this as snapshot evidence.

### Excel log (.xlsx)

1. **Parser input** — Row 20 of the Nevele sheet predicts one lane will reopen in about 40 minutes.
2. **Parser output** — One row record with cell locations, text, sheet and row details, and any recognized timestamp. Formula text and cached values are retained when present.
3. **Model input** — Numbered text from the row, plus the cell and sheet details.
4. **Model output** — `lane_reopening` with modality `forecast`.

### Social posts (.csv)

1. **Parser input** — A post warns of strong coastal winds and icing in the Ardennes.
2. **Parser output** — `row:2` with post text, account, platform, timestamp, and label.
3. **Model input** — Numbered post text, plus the account and other row fields.
4. **Model output** — `weather_warning` citing the post.

### SMS broadcast (.csv)

1. **Parser input** — A broadcast asks crisis staff on standby to report to their rooms.
2. **Parser output** — `row:2` with message text, sending system, audience, timestamp, and label.
3. **Model input** — Numbered message text, plus the system and audience fields.
4. **Model output** — `report_to_crisis_rooms` with modality `planned`.

## Documents and notes

### Word form (.docx)

1. **Parser input** — A form cell reads “evening peak shortfall up to 700 MW 18:00–19:00.”
2. **Parser output** — Document text with paragraph and table-cell locators, plus any recognized time or draft marker.
3. **Model input** — Numbered text including the estimate, with the document metadata.
4. **Model output** — A proposal for `interrupted_load_mw: 700`. The API kept the proposal as evidence without a grid fact.

### Word press release (.docx)

1. **Parser input** — A release says North Sea wind farms stopped during the storm.
2. **Parser output** — Document text with source locators, including paragraph 6, plus any recognized date or draft marker.
3. **Model input** — The numbered text and its metadata.
4. **Model output** — A `generation_outage` report citing paragraph 6.

### HTML press article (.html)

1. **Parser input** — An article says a high-voltage line fell onto the E40 near Nevele.
2. **Parser output** — Visible article text with paragraph locators, title, outlet, and available publication or update time.
3. **Model input** — Numbered article text and the publication metadata.
4. **Model output** — `line_fell_on_roadway` with modality `hearsay`, citing paragraph 5.

### Whiteboard or synoptic notes (.txt)

1. **Parser input** — A whiteboard note mentions a conductor on the E40. A later board snapshot says 220.142 is in and 220.143 is out.
2. **Parser output** — One text record per file with line locators and any recognized title, author, and time. The export gets a snapshot marker.
3. **Model input** — Numbered note text, plus the parsed fields and snapshot marker where present.
4. **Model output** — The whiteboard note yields `line_contact_with_roadway` citing line 4. The later snapshot’s proposals stay as evidence.

## Inputs that skip the model

- **Grid CSVs, contact rosters, and ontology YAML** — The loader registers assets such as `station:328`, their aliases, contacts, and validation rules.
- **Grid GeoJSON** — The web build loads the lines and stations as map geometry.
- **Prepared claims JSON** — The replay posts an existing claim directly to the API, such as `station:328 → incident_event: icing`.

The model proposes a result with a source citation. The API decides whether
it qualifies as a reported fact. [Source routing](../backend/import_dataset.py) · [Model request builder](../backend/app/import_interpretation.py)
