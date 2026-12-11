# <img src="web/public/favicon.svg" alt="" width="28" height="28"> Axiom

[![Build, smoke tests, and release](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml/badge.svg?branch=main&event=push)](https://github.com/lockedin-soft/ultrahack/actions/workflows/delivery.yml?query=branch%3Amain+event%3Apush)
[![Live demo status](https://img.shields.io/website?url=https%3A%2F%2Fultrahack.lockedin.software%2F&label=demo&up_message=online&down_message=offline)](https://ultrahack.lockedin.software/)

**A crisis desk for power-grid operators.** Built for Elia’s Crisis Response Intelligence challenge.

When a storm takes down power lines, updates arrive in chats, emails, call notes, and spreadsheets. Axiom brings those reports onto one map and timeline so operators can see what changed, who reported it, and where sources disagree.

[Open the demo](https://ultrahack.lockedin.software/) · [Open Analysis](https://ultrahack.lockedin.software/#/analysis) · Google sign-in required

## Try the winter storm replay

1. Open **Map** and move the replay clock through Winter Storm Aurel, a simulated Belgian grid crisis. Select a line or substation and open **Reported facts** to see the evidence behind its status.

   ![Belgian grid replay at 17:45 with the source report for the Arlon–Bastogne outage](docs/screenshots/grid-replay.webp)

2. In **Analysis**, choose the Arlon–Bastogne restoration example. It shows when the outage was reported and what had returned to service by the selected time. Open a citation to inspect the source.

   ![Analysis showing the preset questions for investigating the Arlon–Bastogne outage](docs/screenshots/analysis.webp)

AI extracts claims from the exercise reports. The backend links those claims to grid assets, keeps the source excerpts, and flags conflicting accounts. The replay shows only reports available by the selected time.

[Exercise dataset](data/1_dataset_for_teams/README.md) · [API docs](https://ultrahack.lockedin.software/docs) · [Local setup and architecture](docs/developer-guide.md) · [Deployment](deploy/README.md)
