# <img src="web/public/favicon.svg" alt="" width="28" height="28"> Axiom

[![Build, smoke tests, and release](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml/badge.svg?branch=main&event=push)](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml?query=branch%3Amain+event%3Apush)
[![Live demo status](https://img.shields.io/website?url=https%3A%2F%2Fultrahack.lockedin.software%2F&label=demo&up_message=online&down_message=offline)](https://ultrahack.lockedin.software/)

**A crisis desk for power-grid operators.** Built for Elia’s Crisis Response Intelligence challenge.

When a storm takes down power lines, operators have to piece together what happened from chats, emails, call notes, and spreadsheets. Axiom turns those reports into a shared view of the grid.

[Open the demo](https://ultrahack.lockedin.software/) · [Open Analysis](https://ultrahack.lockedin.software/#/analysis) · Google sign-in required

## Features

- **Grid replay.** Follow outages and restoration across the map and timeline as Winter Storm Aurel, a simulated Belgian grid crisis, unfolds.
- **Source evidence.** AI extracts claims from exercise reports. Axiom links equipment reports to the affected line or station and keeps the original excerpt for review.
- **Conflict review.** Compare reports side by side when sources disagree about what happened or when.
- **Analysis.** Ask what happened and get a cited answer for the selected time. The Arlon–Bastogne example traces the outage and partial restoration.

[Exercise dataset](data/1_dataset_for_teams/README.md) · [API docs](https://ultrahack.lockedin.software/docs) · [Local setup and architecture](docs/developer-guide.md) · [Deployment](deploy/README.md)
