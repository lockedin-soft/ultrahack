# <img src="web/public/favicon.svg" alt="" width="28" height="28"> Axiom

[![Build, smoke tests, and release](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml/badge.svg?branch=main&event=push)](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml?query=branch%3Amain+event%3Apush)
[![Live demo status](https://img.shields.io/website?url=https%3A%2F%2Fultrahack.lockedin.software%2F&label=demo&up_message=online&down_message=offline)](https://ultrahack.lockedin.software/)
[![Elia Challenge 3](https://img.shields.io/badge/Elia-Challenge%203-2563eb)](data/1_dataset_for_teams/README.md)
[![API Docs](https://img.shields.io/badge/API-Docs-0f766e)](https://ultrahack.lockedin.software/docs)

**A crisis desk for power-grid operators.** Built for Elia’s Crisis Response Intelligence challenge.

When a storm takes down power lines, operators have to piece together what happened from chats, emails, call notes, and spreadsheets. Axiom turns those reports into a shared view of the grid.

[Open the demo](https://ultrahack.lockedin.software/) · [Open Analysis](https://ultrahack.lockedin.software/#/analysis) · Google sign-in required

## Features

Screens from Winter Storm Aurel, a simulated Belgian grid crisis.

| [Dashboard](https://ultrahack.lockedin.software/) | [Grid map and replay](https://ultrahack.lockedin.software/#/map) |
| --- | --- |
| [![Dashboard with open incidents and items needing attention](docs/screenshots/dashboard.webp)](docs/screenshots/dashboard.webp) | [![Grid map at 17:45 with the Arlon–Bastogne outage report open](docs/screenshots/grid-replay.webp)](docs/screenshots/grid-replay.webp) |
| Open incidents, affected assets, latest updates, and actions that need attention. | An interactive map and replay clock show the reported status of lines and substations at the selected time. |

| [Incident details](https://ultrahack.lockedin.software/#/incidents/a637dabe46c431664de2cb53a6ad34cd54159f5e76f14ea8991214a8e9ecc27a?at=63900) | [Activity and sources](https://ultrahack.lockedin.software/#/activity) |
| --- | --- |
| [![Bastogne incident overview with response team, actions, and equipment](docs/screenshots/incident-details.webp)](docs/screenshots/incident-details.webp) | [![Activity showing the reports behind a disputed grid fact](docs/screenshots/activity.webp)](docs/screenshots/activity.webp) |
| An incident timeline, reported actions and owners, people involved, and affected equipment. | AI extracts claims from exercise reports. Activity shows how those claims changed over time, with source filters and original excerpts. |

| [Conflict Room](https://ultrahack.lockedin.software/#/?at=63900) | [Analysis](https://ultrahack.lockedin.software/#/analysis) |
| --- | --- |
| [![Conflict Room comparing two reported trip times for the same line](docs/screenshots/conflict-room.webp)](docs/screenshots/conflict-room.webp) | [![Analysis comparing two Arlon–Bastogne circuits at two replay times](docs/screenshots/analysis.webp)](docs/screenshots/analysis.webp) |
| Competing reports side by side, with source previews and a way to preview a resolution with a note. Open the trip-time conflict under **Needs attention** on the Dashboard. | Answers with citations for the selected replay time, plus maps, charts, comparisons, and timelines. |

| [Crisis room](https://ultrahack.lockedin.software/#/crisis-room) | [Assistant and reports](https://ultrahack.lockedin.software/#/) |
| --- | --- |
| [![Crisis room showing the grid situation, affected locations, and response priorities](docs/screenshots/crisis-room.webp)](docs/screenshots/crisis-room.webp) | [![Assistant panel with C-trap and shift handover PDFs ready to download](docs/screenshots/assistant.webp)](docs/screenshots/assistant.webp) |
| A fullscreen briefing display with the grid map, affected locations, response priorities, and significant changes. | Replay questions answered with citations, plus downloadable C-trap and shift handover drafts. Open **Assistant** from the Dashboard toolbar. |

## Project links

[Exercise dataset](data/1_dataset_for_teams/README.md) · [API docs](https://ultrahack.lockedin.software/docs) · [Local setup and architecture](docs/developer-guide.md) · [Deployment](deploy/README.md)
