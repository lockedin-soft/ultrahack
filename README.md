# <img src="web/public/favicon.svg" alt="" width="28" height="28"> Axiom

[![Build, smoke tests, and release](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml/badge.svg?branch=main&event=push)](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml?query=branch%3Amain+event%3Apush)
[![Live demo status](https://img.shields.io/website?url=https%3A%2F%2Fultrahack.lockedin.software%2F&label=demo&up_message=online&down_message=offline)](https://ultrahack.lockedin.software/)
[![Elia Challenge 3](https://img.shields.io/badge/Elia-Challenge%203-2563eb)](data/1_dataset_for_teams/README.md)
[![API Docs](https://img.shields.io/badge/API-Docs-0f766e)](https://ultrahack.lockedin.software/docs)

**A crisis desk for power-grid operators.** Built for Elia’s Crisis Response Intelligence challenge.

When a storm takes down power lines, operators have to piece together what happened from chats, emails, call notes, and spreadsheets. Axiom turns those reports into a shared view of the grid.

[Open the demo](https://ultrahack.lockedin.software/) · [Open Analysis](https://ultrahack.lockedin.software/#/analysis) · Google sign-in required

## Features

### Dashboard and incident details

The dashboard shows open incidents, affected assets, latest updates, and actions that need attention. Each incident brings together its timeline, reported actions and owners, people involved, and affected equipment.

### Grid map and replay

The interactive map shows how outages and restoration unfold during Winter Storm Aurel, a simulated Belgian grid crisis. The replay clock shows which lines and substations were reported out or at risk at the selected time. [Open Map](https://ultrahack.lockedin.software/#/map)

![Grid replay at 17:45 with the source report for an Arlon–Bastogne line outage](docs/screenshots/grid-replay.webp)

### Activity and source evidence

Axiom uses AI to extract claims from chats, emails, call notes, and logs, then ties equipment reports to the affected line or station. Activity shows how reports changed over time, with filters by source type and previews of original excerpts. [Open Activity](https://ultrahack.lockedin.software/#/activity)

### Conflict review

The Conflict Room puts competing reports and their sources side by side. Operators can review the history and preview a resolution by choosing a version and adding a note.

### Analysis with citations

Analysis answers questions about what was known at a specific time and cites the underlying reports. Results can include maps, charts, comparisons, or timelines, such as the Arlon–Bastogne outage and partial restoration.

![Analysis workspace with example questions about the Arlon–Bastogne outage](docs/screenshots/analysis.webp)

### Crisis room

A fullscreen briefing view brings the grid map, affected locations, response priorities, and significant changes onto a shared display. [Open Crisis room](https://ultrahack.lockedin.software/#/crisis-room)

### C-trap report

The Assistant generates a downloadable draft PDF for the infrastructure crisis-cell lead, with incident updates, open actions, and source references as of the selected replay time.

## Project links

[Exercise dataset](data/1_dataset_for_teams/README.md) · [API docs](https://ultrahack.lockedin.software/docs) · [Local setup and architecture](docs/developer-guide.md) · [Deployment](deploy/README.md)
