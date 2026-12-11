# <img src="web/public/favicon.svg" alt="" width="28" height="28"> Axiom

[![Build, smoke tests, and release](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml/badge.svg?branch=main&event=push)](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml?query=branch%3Amain+event%3Apush)
[![Live demo status](https://img.shields.io/website?url=https%3A%2F%2Fultrahack.lockedin.software%2F&label=demo&up_message=online&down_message=offline)](https://ultrahack.lockedin.software/)
[![Elia Challenge 3](https://img.shields.io/badge/Elia-Challenge%203-2563eb)](data/1_dataset_for_teams/README.md)
[![API Docs](https://img.shields.io/badge/API-Docs-0f766e)](https://ultrahack.lockedin.software/docs)

**Ontology-powered crisis intelligence for power-grid operators.** Built for Elia’s Crisis Response Intelligence challenge.

When a storm hits, critical updates are scattered across chats, emails, calls, and logs. Axiom connects those reports to grid assets, incidents, and response actions so every team can see what changed, what’s disputed, and what needs attention.

[Open the demo](https://ultrahack.lockedin.software/) · [Open Analysis](https://ultrahack.lockedin.software/#/analysis) · Google sign-in required

![Messages, calls, and documents flow into Axiom. Its ontology connects source reports, extracted claims, and affected assets so teams can see what changed, know who owns the work, and brief the next shift.](docs/crisis-picture.gif)

## Features

Screens from Winter Storm Aurel, a simulated Belgian grid crisis.

| [Crisis command dashboard](https://ultrahack.lockedin.software/) | [Grid intelligence and replay](https://ultrahack.lockedin.software/#/map) |
| --- | --- |
| [![Dashboard with open incidents and items needing attention](docs/screenshots/dashboard.webp)](docs/screenshots/dashboard.webp) | [![Grid map at 17:45 with the Arlon–Bastogne outage report open](docs/screenshots/grid-replay.webp)](docs/screenshots/grid-replay.webp) |
| See the operational picture at a glance, from open incidents and outages to updates and actions that need attention. | Replay the storm minute by minute and see where reported outages and restoration changed the grid. |

| [Incident coordination](https://ultrahack.lockedin.software/#/incidents/a637dabe46c431664de2cb53a6ad34cd54159f5e76f14ea8991214a8e9ecc27a?at=63900) | [Evidence traceability](https://ultrahack.lockedin.software/#/activity) |
| --- | --- |
| [![Bastogne incident overview with response team, actions, and equipment](docs/screenshots/incident-details.webp)](docs/screenshots/incident-details.webp) | [![Activity showing the reports behind a disputed grid fact](docs/screenshots/activity.webp)](docs/screenshots/activity.webp) |
| Investigate each incident in one view, with its timeline, action owners, response team, and affected equipment. | Follow AI-extracted claims back to original reports and see how the evidence changed over time. |

| [Human-in-the-loop conflict review](https://ultrahack.lockedin.software/#/?at=63900) | [Source-grounded AI analysis](https://ultrahack.lockedin.software/#/analysis) |
| --- | --- |
| [![Conflict Room comparing two reported trip times for the same line](docs/screenshots/conflict-room.webp)](docs/screenshots/conflict-room.webp) | [![Analysis comparing two Arlon–Bastogne circuits at two replay times](docs/screenshots/analysis.webp)](docs/screenshots/analysis.webp) |
| Compare contradictory reports side by side and preview a resolution with an operator’s rationale. Trip-time conflicts appear under **Needs attention** on the Dashboard. | Ask what changed by a given time and get cited answers with maps, charts, comparisons, or timelines. |

| [Crisis room briefing](https://ultrahack.lockedin.software/#/crisis-room) | [AI Assistant and handover](https://ultrahack.lockedin.software/#/) |
| --- | --- |
| [![Crisis room showing the grid situation, affected locations, and response priorities](docs/screenshots/crisis-room.webp)](docs/screenshots/crisis-room.webp) | [![Assistant panel with SITREP and shift handover PDFs ready to download](docs/screenshots/assistant.webp)](docs/screenshots/assistant.webp) |
| Give every team the same briefing on grid status, affected locations, and response priorities. | Ask replay questions or generate draft situation reports (SITREPs) and shift handover PDFs from the same evidence. Assistant is available from the Dashboard toolbar. |

## Project links

[Exercise dataset](data/1_dataset_for_teams/README.md) · [API docs](https://ultrahack.lockedin.software/docs) · [Local setup and architecture](docs/developer-guide.md) · [Deployment](deploy/README.md)
