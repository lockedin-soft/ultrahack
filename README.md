# Reusable demo recording setup

Record a **real, already-running web app** using a reusable Playwright flow.
No incident dataset, sample product or scenario-specific application is included.
The recorder does not build an app, seed data, fabricate UI state or publish videos.

## One-time setup

Requires Node.js 22+ and FFmpeg (`ffmpeg` + `ffprobe`, with `libx264`) on PATH.

```sh
npm ci
npm run demo:browser
```

Only Chromium's headless shell is needed for unattended capture. Dependencies are
pinned in the lockfile. Reuse this checkout and browser cache for subsequent runs;
do not reinstall tools for every clip.

## Record any authorized web preview

Start the target app using its own run instructions. Create a task-local trusted
ES module, such as `.demo-tools/flow.mjs`, exporting a default async function with
signature `(page, {expect})`. It receives a Playwright Page already navigated to
the target URL and Playwright's retrying `expect` assertions.

Put **only the target app's real interactions and outcome assertions** in that
function. Use role/test-id locators, check the initial state, act through the UI,
and assert the visible result. Avoid arbitrary sleeps for readiness; use short
viewing holds only to make the clip readable. Aim for 15–45 seconds when useful,
but do not pad a shorter action just to meet a duration.

```sh
npm run demo -- \
  --url http://127.0.0.1:3000 \
  --flow .demo-tools/flow.mjs \
  --output recordings/first-run \
  --revision "$(git rev-parse HEAD)"
```

`--revision` must identify the **app being recorded**; when recording another
checkout, obtain that checkout's revision instead. Omit it rather than inventing
one. A flow is executable local code: use trusted files, not downloaded scripts.

To author the flow quickly, reuse an existing focused UI test. Alternatively,
install the full Chromium build with `npx playwright install chromium` once and
use `npx playwright codegen http://127.0.0.1:3000` in a separate clean browser.
Copy its generated actions and assertions into the default-exported function;
the recorder owns browser/context creation and initial navigation. Do not copy
test-runner wrappers, personal storage or credentials into the flow.

### Options and artifacts

`npm run demo -- --help` lists every option. Supported overrides:

- `--viewport 390x844`: viewport/video dimensions; desktop is 1280x720.
- `--timeout-ms 10000`: per-action/navigation/assertion timeout, not a whole-flow deadline.
- `--hold-ms 1500`: final-frame viewing time; set 0 to disable.
- `--allow-remote`: explicit permission to target an authorized non-loopback preview.

Each run requires a **new output directory**, preventing overwrite or stale
evidence. The result contains:

| File | Meaning |
|---|---|
| `demo.mp4` | Silent H.264/yuv420p export, metadata stripped, fast-start enabled |
| `demo.webm` | Original browser capture |
| `final.png` | Final viewport screenshot |
| `manifest.json` | Supplied app revision, target without query/fragment, viewport, actual video duration and dimensions |

Odd viewport dimensions are rounded down by one pixel for H.264 compatibility.
Context closure finalizes capture **before** video publication/export. The MP4
is probed and decoded before success is reported. Failed navigation, flow
assertions or export remove that run's partial artifacts and return nonzero.
An existing output directory is never deleted. Usage errors return exit 2;
runtime/flow failures return 1. CLI stdout uses compact TOON scalar records.

The recorder captures the main page only; secondary page recordings are discarded.
For a multi-window flow or authenticated/prepared context, use the workspace
skill's direct Playwright recipe and explicitly scope the additional surfaces.
There is no personal profile/CDP connection, automatic login or real-user session
reuse. Actions still reach the target app: use an authorized preview/test account.
Do not record credentials, private information or unrelated applications.
Query stripping and media metadata removal do not redact on-screen information.
Inspect both the actual clip and screenshot before sharing.

## Skills selected for fast recording

**Primary: the existing workspace `agent-demo` skill**
(`6ba32d6d-e58d-4d10-976f-c958a26eeba8`). It already contains:

- The isolated Playwright `recordWebDemo` pattern generalized by this setup.
- FFmpeg export/probe/decode and safe attachment guidance.
- Native capture recipes: iOS Simulator (`simctl`), Android emulator (`adb`),
  CLI/TUI (`asciinema` + `agg`), isolated desktop/window capture.

Read it through Multica when needed:

```sh
"$MULTICA_CLI_PATH" skill get 6ba32d6d-e58d-4d10-976f-c958a26eeba8 --with-content --output json
```

Use the installed `find-docs` skill for current Playwright/FFmpeg API questions.
Use `asc-shots-pipeline` only for iOS screenshot automation, not web recordings.
No agent configuration or shared skill was changed.

External candidates found:

- [playwright-recording](https://www.skills.sh/digitalsamba/agent-video-toolkit/playwright-recording):
  focused browser capture guidance. Optional; overlaps the existing workspace recipe.
- [demo-reel](https://www.skills.sh/gnawbit/tabretake/demo-reel):
  browser capture plus captions/zoom/frame/GIF rendering. Optional for polished
  promotional clips, not required for fast implementation evidence.

Neither external skill was installed. Prefer the already-available recipe and
small recorder over a second video framework. Native/mobile recording follows
the primary skill's platform recipes; this executable automates browser capture.

## Verification and delivery

```sh
npm test
```

The focused checks use a temporary neutral HTML form solely to test recording;
they do not ship a sample application or incident dataset. They cover real UI
actions, failed assertions/navigation, isolation, output preservation, argument
validation, final artifacts and MP4 codec/decodability.

Attach the inspected MP4 to the actual work item, with the target app's revision,
demonstrated outcome and checks. Do not commit raw recordings or generated flows.
Use the triggering thread's parent when replying on an existing discussion.

```sh
"$MULTICA_CLI_PATH" issue comment add "$ISSUE" \
  --content-file ./result.md --attachment ./recordings/first-run/demo.mp4
```

References: [Playwright video lifecycle](https://playwright.dev/docs/videos),
[codegen](https://playwright.dev/docs/codegen),
[FFmpeg documentation](https://ffmpeg.org/ffmpeg.html).
