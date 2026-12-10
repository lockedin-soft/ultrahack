# What each exercise file produces

**Read each example in two steps.** The parser turns a source excerpt into a
record. The model reads that record and proposes a result. Excerpts and
fields are shortened. Times shown here are Brussels time.

## Messages and speech

### Call note (.txt)

- `CALL NOTE — 2027-01-19 19:25` and `220.142 en service depuis 18h48, 220.143 hors service. Communiqué 19h00 à corriger.` → **parser** → one note, call time **19:25**, summary on line 8, caller Camille, recipient Julien, logger Jolien.
- Full note + parsed call fields → **model** → line **220.142 back since 18:48**, line **220.143 still down**, and a request to correct the public statement. The API saved two statuses and kept the request as evidence.

### Teams (.json)

- `220.135: tripped 16:42, patrol on its way.` → **parser** → message `/messages/10`, sender Mathieu, message time **16:47**.
- Message text + sender and time + earlier messages from the conversation → **model** → `220.135 out_of_service` with a reported trip time of **16:42**.

### WhatsApp (.txt)

- `19/01/2027, 18:49 - Amélie Masson: 220.142 en service! Merci à tous.` → **parser** → message text at `L18`, sender Amélie, message time **18:49**.
- `220.142 en service! Merci à tous.` + chat metadata + earlier messages → **model** → `220.142 in_service`, marked as `observed`.

### Jabber (.txt)

- `[2027-02-25 11:22:00] <Lars Dewaele> Jabber room open. Teams/SharePoint/Pulse are down. Use this + phones.` → **parser** → message text at `L2`, sender Lars, time **11:22**, room **SYN-S3 crisis**.
- Message text + room, sender, and time → **model** → no saved output for this S3 example.

### Briefing transcript (.txt)

- `[14:01:15] Koenraad Verbist: All planned works are postponed.` → **parser** → one turn at `L7`, speaker Koenraad, turn clock **14:01:15**. The excerpt leaves the transcript’s availability time unknown.
- `All planned works are postponed.` + speaker and turn clock → **model** → `planned_works_postponed`, kept as a work report.

### Email (.eml)

- `Suite à la perte des liaisons 220.142 et 220.143 Arlon-Bastogne (15h12)` → **parser** → plain-text body at `mime:1`, sender Julien, email time **15:31**, subject and recipient fields.
- Numbered email text + headers → **model** → two outage reports, **220.142** and **220.143**, both dated **15:12**.

## Logs, snapshots, and broadcasts

### EEComm (.pdf)

- `Evening peak shortfall up to 700 MW: tranches 7+8 PREPARED (not activated)` → **parser** → extracted text from `page:1`, snapshot time **17:55**, author **CCP secretary**.
- Numbered page text + the passage tagged `p2` + snapshot metadata → **model** → `planned work_update` citing `p2`. The API kept the passage as evidence of preparation.

### Excel log (.xlsx)

- `18u53 CCNO open schatting: over ca. 40 min 1 rijstrook vrij (CCI)` → **parser** → sheet `380-141 Nevele`, row 20, cell locations, clock text `18u53`.
- Numbered row text + sheet and cell details → **model** → `lane_reopening` with modality `forecast`. The estimate is **one lane free in about 40 minutes**.

### Social posts (.csv)

- `Code oranje voor windstoten tot 110 km/u aan de kust en ijzel in de Ardennen vanaf 14u. #stormAurel` → **parser** → post text at `row:2`, account `@KMI_synthetic`, platform X, time **14:12**.
- Numbered post text + account, platform, and time → **model** → `weather_warning` covering **coastal gusts and Ardennes icing**.

### SMS broadcast (.csv)

- `Crisis staff on standby report to crisis rooms.` → **parser** → SMS text at `row:2`, system **Actito**, audience **All crisis staff**, time **14:03**.
- Numbered SMS text + system and audience → **model** → `report_to_crisis_rooms` with modality `planned`. It records the instruction to report.

## Documents and notes

### Word form (.docx)

- `evening peak shortfall up to 700 MW 18:00-19:00` → **parser** → text from a cell in the notification form, with its Word table locator.
- Numbered form text + document metadata → **model** → `interrupted_load_mw: 700`. The source gives an estimate. The API kept the proposal as evidence without creating a grid fact.

### Word press release (.docx)

- `Ongeveer 1.900 MW windproductie is tijdelijk niet beschikbaar.` → **parser** → text from paragraph 6, with the release's **15:40** date marker.
- Numbered release text + document metadata → **model** → `generation_outage` citing paragraph 6, which reports about **1,900 MW** temporarily unavailable.

### HTML press article (.html)

- `Op de E40 in Nevele is een hoogspanningskabel op de rijbaan gevallen.` → **parser** → visible text at `paragraph:5`, outlet **De Dagelijkse Stroom**, published at **16:55**.
- Numbered article text + outlet and publication time → **model** → `line_fell_on_roadway`, labeled `hearsay`.

### Whiteboard or synoptic notes (.txt)

- `Nevele 380.141: geleider op E40, 1,8 km.` → **parser** → one note at `L1-L6`, author Eline, note time **16:50**.
- Numbered note text + title, author, and time → **model** → `line_contact_with_roadway` citing line 4. The useful link is **circuit 380.141 → conductor on the E40**.

## Data loaded directly

- Grid CSVs and rosters → **reference loader** → circuits, stations, and contacts. Example: `220.142` resolves to `circuit:243-328`.
- Ontology YAML → **configuration loader** → fields such as `operating_status` and rules for validating their values.
- Grid GeoJSON → **web build** → station and line geometry for the map.
- Prepared claims JSON → **API** → an existing claim, such as `station:328 → incident_event: icing`.

[Dataset files](../data/1_dataset_for_teams) · [Source routing](../backend/import_dataset.py)
