# Import examples by data type

**Start with a [call note](#call-note-txt) or an [EEComm snapshot](#eecomm-pdf).**
Each block shows the source, the parsed record, the model request, and the
proposal. Text and fields are shortened. The Jabber proposal is illustrative.

## Messages and speech

### Call note (.txt)

```text
File       CALL NOTE — 19:25. From: Camille. To: Julien. Logged by: Jolien.
           Line 8: 220.142 back since 18:48. 220.143 down. Correct the 19:00 statement.
Parser     locator=L1-L8, caller=Camille, recipient=Julien, logger=Jolien, time=19:25 Brussels
Model in   body=<whole note>, metadata=<parsed fields>, preceding=[]
Model out  line=8 → 220.142 in_service since 18:48, 220.143 out_of_service, correction_needed
```

The API stores the two statuses and keeps the correction request as evidence.

### Teams (.json)

```text
File       messages[10].body.content = "220.135: tripped 16:42, patrol on its way."
Parser     locator=/messages/10, sender=Mathieu, message_time=16:47 Brussels
Model in   body="220.135: tripped 16:42, patrol on its way." + metadata and earlier messages
Model out  subject=220.135, name=operating_status, value=out_of_service
```

### WhatsApp (.txt)

```text
File       19/01/2027, 18:49 - Amélie Masson: 220.142 en service! Merci à tous.
Parser     locator=L18, sender=Amélie, message_time=18:49 Brussels
Model in   body="220.142 en service! Merci à tous." + metadata and earlier messages
Model out  subject=220.142, value=in_service, modality=observed
```

### Jabber (.txt)

```text
File       Lars: "Jabber room open. Teams/SharePoint/Pulse are down."
Parser     locator=L2, sender=Lars, message_time=11:22 Brussels
Model in   body="Jabber room open. Teams/SharePoint/Pulse are down." + metadata
Model out  Example proposal: a communications outage report citing L2
```

### Briefing transcript (.txt)

```text
File       Koenraad at 14:01:15: "All planned works are postponed."
Parser     locator=L7, speaker=Koenraad, turn_clock=14:01:15, source_time=null
Model in   body="All planned works are postponed." + speaker and turn clock
Model out  kind=work, name=planned_works_postponed
```

The turn clock says when Koenraad spoke. The transcript’s availability time is unknown.

### Email (.eml)

```text
File       From: Julien Lambotte. Date: 15:31. Body: Arlon–Bastogne links 220.142 and 220.143 lost.
Parser     locator=mime:1, plain-text body, sender and recipient fields, subject and time
Model in   line_id=3, text="Arlon–Bastogne links 220.142 and 220.143 lost." + header metadata
Model out  220.142 out_of_service, 220.143 out_of_service
```

## Logs, snapshots, and broadcasts

### EEComm (.pdf)

```text
File       17:55 snapshot, page 1: "Tranches 7+8 PREPARED (not activated)."
Parser     locator=page:1, text=<page text>, snapshot_time=17:55 Brussels, author=CCP secretary
Model in   numbered lines + excerpt p2="Tranches 7+8 PREPARED (not activated)." + metadata
Model out  span=p2, kind=work, modality=planned, name=work_update
```

EEComm proposals stay as snapshot evidence. This one records preparation.

### Excel log (.xlsx)

```text
File       Nevele sheet, row 20: "18u53 CCNO open schatting: over ca. 40 min 1 rijstrook vrij."
Parser     sheet="380-141 Nevele", row=20, text and cell locators
Model in   numbered row text="Estimate: one lane free in about 40 minutes." + cell metadata
Model out  name=lane_reopening, modality=forecast
```

### Social posts (.csv)

```text
File       X post by @KMI_synthetic: "Strong coastal winds and icing in the Ardennes."
Parser     locator=row:2, account=@KMI_synthetic, platform=X, timestamp=14:12 Brussels
Model in   numbered post text + account, platform and time
Model out  kind=communication, name=weather_warning
```

### SMS broadcast (.csv)

```text
File       Actito to all crisis staff: "Crisis staff on standby report to crisis rooms."
Parser     locator=row:2, system=Actito, audience="All crisis staff", timestamp=14:03 Brussels
Model in   numbered message text + system, audience and time
Model out  kind=work, name=report_to_crisis_rooms, modality=planned
```

## Documents and notes

### Word form (.docx)

```text
File       Table cell: "evening peak shortfall up to 700 MW 18:00–19:00"
Parser     locator=word/document.xml, with a locator for the source table cell
Model in   line 16="evening peak shortfall up to 700 MW 18:00–19:00" + document metadata
Model out  name=interrupted_load_mw, value=700
```

The API kept this proposal as evidence.

### Word press release (.docx)

```text
File       Paragraph 6 reports that North Sea wind farms stopped during the storm.
Parser     locator=word/document.xml, paragraph and table locators, date marker=15:40
Model in   numbered release text + publication or draft metadata when available
Model out  kind=occurrence, name=generation_outage, citing paragraph 6
```

### HTML press article (.html)

```text
File       Article from De Dagelijkse Stroom: "A high-voltage line fell onto the E40 near Nevele."
Parser     locator=paragraph:1, visible text with paragraph locators, outlet and publication time
Model in   line 5=<E40 report> + title, outlet and publication metadata
Model out  name=line_fell_on_roadway, modality=hearsay
```

### Whiteboard or synoptic notes (.txt)

```text
File       Whiteboard: "Nevele 380.141: conductor on E40."
Parser     locator=L1-L6, title and author, time=16:50 Brussels
Model in   numbered note text + metadata. A board export also gets a snapshot marker.
Model out  name=line_contact_with_roadway, citing L4
```

## Inputs that skip the model

```text
Grid CSVs + contact rosters + ontology YAML → asset IDs, aliases, people and validation rules
Grid GeoJSON                              → line and station geometry for the map
Prepared claims JSON                      → direct API write, e.g. station:328 incident_event=icing
```

The model proposes a result with a citation. The API decides whether it
qualifies as a reported fact. [Source routing](../backend/import_dataset.py) · [Model request builder](../backend/app/import_interpretation.py)
