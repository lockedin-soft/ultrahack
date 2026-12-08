# Signal Room — synthetic incident replay

Local-only demonstrator for the Elia Crisis Response Intelligence challenge.
**All incident data, contacts, regions and asset positions are fictional.**
No live integrations, credentials, approvals or sending capabilities.

## Run

Requires Node.js 22+ for tests and Python 3 for the local server. No npm dependencies.

```sh
npm start
# Open http://127.0.0.1:4173
```

Use Next update, Previous update or Replay time to advance and rewind the incident.
The map uses fictional latitude/longitude positions on a schematic exercise grid;
it is not a real grid map or electrical topology. Each asset has exactly one pin.
Click a pin to inspect its sourced status. Source links open the original ledger
entry, including sender role, channel, event time and receipt time.

## Replay and human review

- 13:30: North regional centre reports Substation B out of service.
- 13:40: maintenance C explicitly receives that outage update.
- 14:05: infrastructure reports B restored; regional confirmation is pending.
- 14:21: the 14:20 unsent press draft conflicts with that report. Maintenance C
  and the communication room are potentially stale. B's pin remains qualified:
  back in service, not yet confirmed by the regional centre. Ask the fictional
  North duty controller to confirm.
- 14:25: North regional centre confirms restoration and client D supply.
  The internal client contact gets a call reminder, not an automatic call.
- 14:28 / 14:29: prerecorded human receipt and draft withdrawal clear stale flags.
  They are synthetic input events, not actions performed by the application.

Select **Review draft** to see a sourced, unsent message awaiting human review.
There is deliberately no send or approval button. Advancing time cannot send
anything. No newer receipt means *potentially* stale, not proven ignorance.
The 0–1 coherence scores are illustrative rules, not calibrated probabilities.
After confirmation, operational confidence and stale outgoing drafts are separate.

The South Vale incident adds an unconfirmed field report resolved as auxiliary
lights only. A translated duplicate does not add confirmation, and a delayed
pre-restoration Aster report does not roll back its restored pin.

## Checks and recording

```sh
npm test
```

Tests compare the actual projection with all five answer-key snapshots and cover
uncertainty, draft precedence, confirmation/receipt/withdrawal boundaries,
delayed delivery, multilingual duplicates, review-only provenance and rewinding.
The UI consumes the fixture only, never the answer key.

Optional browser checks and a 20–45 second isolated recording (server must run):

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/replay_ui.py
# recordings/demo.webm and desktop/mobile screenshots
ffmpeg -y -i recordings/demo.webm -c:v libx264 -pix_fmt yuv420p -an recordings/demo.mp4
```

The browser script opens a new headless context, uses only the local synthetic
preview, asserts rendered transitions and saves the video only after closing the
context. No personal browser profile or tabs are used.

## Data and design

`data/synthetic-incident.json` holds 14 manually authored events across two
fictional regions, three assets and a fictional client. Emails use `.invalid`;
phone fields are non-dialable identifiers. The four Substation B times preserve
the challenge brief's illustrative replay. Other events are invented exercise
material. No sanitised real incident dataset is assumed.

`data/conflict-answer-key.json` records planted findings, negative controls,
expected snapshots, scoring labels and draft examples. `replay.js` derives
status and communication needs from visible source events; it does not read the
answer key. `app.js` renders that projection in text, pins, findings and drafts.
State is recomputed on each timeline change; future evidence is never retained.
Draft creation times never supersede operational observations.

## Controlled-environment path

This demonstrator has no cloud services, remote map tiles or model calls.
Serve its static files inside the controlled environment; the dataset is fetched
only from that origin. There is no backend or access control, so use the loopback
preview for this exercise, not a production deployment. A production system
would need authenticated internal access, authorised data ingestion, durable
audit/receipt records and a separate human approval/send workflow. Multilingual
messages here are authored source records with explicit duplicate metadata;
this is not general-purpose language understanding or AI extraction.
