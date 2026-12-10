# What we get from the exercise files

**Start with the [19:25 call](#call-note-txt) and the [17:55 EEComm PDF](#eecomm-pdf).**
Both report on the storm. The call updates two circuits. The PDF preserves a
plan that had yet to be activated.

## Messages and speech

### Call note (.txt)

```text
CALL NOTE  —  2027-01-19 19:25
CCC vérifie avec CC-Sud: 220.142 en service depuis 18h48, 220.143 hors service. Communiqué 19h00 à corriger.
```

At **19:25**, the call reported that **220.142 had been back since 18:48** and
**220.143 was still down**. S1 saved both statuses. The note also says the
19:00 public statement needs correcting. That stayed as a request.
[220.142 claim](https://ultrahack.lockedin.software/env/s1/api/claims/b3e3576b-af04-4fd0-a33b-8d542bea20cf) · [220.143 claim](https://ultrahack.lockedin.software/env/s1/api/claims/7164140c-4474-4b43-80aa-224c7fc360d5)

### Teams (.json)

> 220.135: tripped 16:42, patrol on its way.

The message arrived at **16:47**. S1 saved **220.135 out of service** with a
reported trip time of **16:42**. The patrol is on its way.

### WhatsApp (.txt)

```text
19/01/2027, 18:49 - Amélie Masson: 220.142 en service! Merci à tous.
```

S1 saved another report that **220.142 was back in service**. This message
gives the **18:49 message time**. The call above gives the earlier
**18:48 restoration time**.

### Jabber (.txt)

```text
[2027-02-25 11:22:00] <Lars Dewaele> Jabber room open. Teams/SharePoint/Pulse are down. Use this + phones.
```

This S3 message records **which tools were reported down** and **where the
team moved its coordination**. The importer can read the message, sender,
and time. There is no saved model result for this excerpt.

### Briefing transcript (.txt)

> [14:01:15] Koenraad Verbist: All planned works are postponed.

This is a **decision to postpone planned work**. S1 kept it as a work report.
**14:01:15** is when Koenraad spoke during the briefing. The transcript’s
publication time is unknown.

### Email (.eml)

> Suite à la perte des liaisons 220.142 et 220.143 Arlon-Bastogne (15h12)

The email was sent at **15:31** and reported losing **both Arlon–Bastogne
lines at 15:12**. S1 saved an outage report for each line.

## Logs, snapshots, and broadcasts

### EEComm (.pdf)

```text
Evening peak shortfall up to 700 MW: tranches 7+8 PREPARED (not
activated)
```

The **17:55 snapshot** reports a possible shortfall and says two tranches
were prepared. S1 kept this as **planned work**, with the original passage
as evidence. There is no activation event from this snapshot.

### Excel log (.xlsx)

> 18u53 CCNO open schatting: over ca. 40 min 1 rijstrook vrij (CCI)

Row 20 of the Nevele sheet gives an **estimate** that one lane will be free
in about 40 minutes. S1 kept a **reopening forecast** tied to that row.

### Social posts (.csv)

> Code oranje voor windstoten tot 110 km/u aan de kust en ijzel in de Ardennen vanaf 14u. #stormAurel

The post warns of **coastal gusts up to 110 km/h** and **icing in the
Ardennes from 14:00**. S1 kept it as a weather warning.

### SMS broadcast (.csv)

> Crisis staff on standby report to crisis rooms.

The message asks staff **to report to the crisis rooms**. S1 kept the
instruction as planned work. Staff arrival would need its own evidence.

## Documents and notes

### Word form (.docx)

> evening peak shortfall up to 700 MW 18:00-19:00

This is an **estimated shortfall of up to 700 MW**. The model proposed
`interrupted_load_mw: 700`, which reads like an actual interruption.
S1 kept the proposal as evidence without creating a grid fact.

### Word press release (.docx)

> Ongeveer 1.900 MW windproductie is tijdelijk niet beschikbaar.

The release reports **about 1,900 MW of wind generation temporarily
unavailable**. The import kept a generation-outage report citing the release.

### HTML press article (.html)

> Op de E40 in Nevele is een hoogspanningskabel op de rijbaan gevallen.

The article reports that a **high-voltage line fell onto the E40 near
Nevele**. S1 recorded it as a secondary report, labeled `hearsay`.

### Whiteboard or synoptic notes (.txt)

> Nevele 380.141: geleider op E40, 1,8 km.

The whiteboard ties the **conductor on the E40** to **line 380.141**. S1 kept
that association as an occurrence report. The later synoptic board export
is a snapshot and stays as supporting evidence.

## Data loaded directly

- **Grid CSVs and rosters** supply named stations, circuit aliases, and contacts. For example, `220.142` resolves to `circuit:243-328`.
- **Ontology YAML** defines supported fields such as `operating_status`.
- **Grid GeoJSON** supplies station and line geometry for the map.
- **Prepared claims JSON** contains claims ready to replay, such as `incident_event: icing` for `station:328`.

[Dataset files](../data/1_dataset_for_teams) · [Source routing](../backend/import_dataset.py)
