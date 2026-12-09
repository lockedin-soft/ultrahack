# Desktop demo capture and editing

`demo/` is the canonical guide and source of truth for ultrahack's desktop-web
video workflow: the LOCK-7 recorder, LOCK-11 Remotion composition and LOCK-10
**Collect → Understand → Approve** storyboard. No workspace skill, Multica
attachment or personal browser session is required.

The two tools have independent pinned npm packages/lockfiles, outside the
product workspaces. Product install/build/runtime paths do not import them.
Footage, renders, local inputs and browser caches are ignored. `web/` is unchanged.

## Prerequisites and license

Use Node.js **22.12+**, npm, FFmpeg and ffprobe on PATH, with libx264.
Remotion requires macOS 15+ or a supported Linux distribution with its
[system dependencies](https://www.remotion.dev/docs/miscellaneous/linux-dependencies).
Linux is documented but not verified here. Initial package/browser downloads
need internet; capture/render are local. Commands below use a POSIX shell.

Remotion **4.0.549** is pinned. Its [license](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)
and [4.0 terms](https://www.remotion.dev/docs/terms-4-0) permit free use by
individuals, for-profit organizations with up to 3 employees, non-profits and
non-commercial evaluation. **Do not assume the owning/operating organizations
qualify based on video-crew size.** Ineligible entities need a Company License.
The [FAQ](https://www.remotion.dev/docs/license/faq) distinguishes Creators
($25/person/month) from Automators ($0.01/render, $100/month minimum), including
scripted render CLI use as automation. Confirm the entities and use case before
production use. This smoke is a non-commercial suitability evaluation only.
No purchase, cloud renderer or deployment change is included. Recheck terms
before upgrades; the general terms page describes upcoming 5.0.

## Install and check

From the repository root:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
(cd web-recorder && npm ci && npm run demo:browser)
(cd remotion-editor && npm ci && npm run browser)
(cd web-recorder && npm run typecheck && npm test)
(cd remotion-editor && npm run typecheck && npm test)
```

Keep the same absolute `PLAYWRIGHT_BROWSERS_PATH` for recorder installation,
tests and capture. This is an ignored demo-local cache, not a personal profile.
Remotion downloads its own dedicated browser.

Both tools use strict TypeScript and the same pinned `typescript`, `tsx` and
Node types. `npm run typecheck` checks source, examples and tests; the recorder
also checks local TypeScript flows when present. Node tools need no React,
Vite or Tailwind. Those remain frontend/editor concerns, not recorder dependencies.

### Code map

| Location | Responsibility |
|---|---|
| `web-recorder/src/cli.ts` | Argument parsing, help, structured output and exit codes |
| `web-recorder/src/record-web.ts` | `DemoFlow`, typed options/defaults, isolated capture lifetime and validated export |
| `web-recorder/examples/` | Test-only synthetic fixture and typed example flow |
| `web-recorder/tests/` | CLI/capture acceptance tests and typed flow fixtures |
| `remotion-editor/src/Composition.tsx` | Editable React composition |
| `remotion-editor/src/timeline.ts` | Edit schema, timing and source-duration validation |
| `remotion-editor/examples/` | Editable smoke and proposed product storyboards |
| `remotion-editor/tests/` | Stable behavior fixtures; shipped examples checked separately |

Test filenames are explicit in each package's `test` script. Behavior tests
do not depend on the durations of editable storyboards.

## Capture the actual application

Start the authorized app with its [own run instructions](../README.md).
The current baseline is an empty workspace, not a working incident replay.
The proposed storyboard does not establish that its capabilities exist.

Before capture, prepare these inputs in ignored `demo/web-recorder/local/`:

- A trusted `flow.ts` default-exporting a `DemoFlow`. It receives a navigated
  Playwright page and retrying assertions; do not create another browser/context.
- A source/reset note: actual app revision, synthetic fixture ID/version,
  starting incident time, legitimate reset/reseed steps and their observed
  outcome. Fresh browser storage does **not** reset backend or approval state.
- A shot/take name and evidence needed: sources, timestamps, uncertainty and
  genuine human review. Flow code executes locally: never load untrusted modules.

The small flow interface is:

```ts
import type {Page, expect} from '@playwright/test';

interface DemoFlow {
  (page: Page, assertions: {expect: typeof expect}): Promise<void>;
}
```

Import `DemoFlow` from `../src/record-web` when writing a flow under `local/`.
See `web-recorder/examples/smoke-flow.ts` for a complete **test-only** example.
Use role/test-id locators and exact visible outcomes. Locator/assertion waits
establish readiness; viewing holds only make footage readable. Do not inject
application state or add fake controls. Flow modules can have real effects:
use an authorized synthetic preview/test account, never credentials/private data.

From the repository root, after preparing the real flow and reset:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
cd web-recorder
npm run typecheck
npm run demo -- --url http://127.0.0.1:5173 --flow ./local/flow.ts --output ./recordings/collect-take-1 --viewport 1920x1080 --revision "$(git rev-parse HEAD)"
mkdir -p ../remotion-editor/public/media ../remotion-editor/out
cp ./recordings/collect-take-1/demo.mp4 ../remotion-editor/public/media/collect-take-1.mp4
cd ../remotion-editor
mkdir -p local
cp examples/storyboard.json local/edit.json
```

**No smoke run is needed first:** the handoff creates the ignored media/output
directories. The revision command identifies this checkout; supply the actual
target revision as a quoted value if recording another checkout. Omit
`--revision` when unknown. Inspect the finalized take before editing, retain the
original/manifest and record the actual reset, not an assumed deterministic one.

### Recorder contract

Run `npm run demo -- --help` in `demo/web-recorder/` for every flag and default.
All existing flags remain: `--url`, `--flow`, `--output`, `--viewport`,
`--timeout-ms`, `--hold-ms`, `--revision`, `--allow-remote` and `--help`.
`--timeout-ms` applies per action/navigation/assertion, not to the whole flow.
Non-loopback targets require `--allow-remote` and actual authorization.

Each run requires a **new output directory**. Successful capture produces:

- `demo.mp4`: silent H.264/yuv420p; odd dimensions round down by one pixel.
- `demo.webm`: finalized main-page source recording.
- `final.png`: final visible state.
- `manifest.json`: revision, target without query/fragment, viewport and actual
  dimensions/duration. Metadata removal does not redact on-screen information.

The context closes before video publication. Export strips copied metadata,
probes the MP4 and decodes it completely before success. Additional-page videos
are discarded; multi-window/prepared-auth contexts are not supported here.
No personal profile or CDP session is used.

Navigation, assertion or export failure removes only this run's new directory;
existing outputs are never overwritten/deleted. Exit codes: **0** success,
**2** usage errors (including unknown flags/positionals), **1** capture/flow
errors. Structured errors/results use compact TOON scalar records on stdout.

## Synthetic smoke capture

The neutral fixture checks the pipeline, **not ultrahack behavior**. It is not
a recreated product screen, incident dataset or final demo. Its real button
changes a visible status. The export repeats the same 2.4-second selection in
three editorial chapters to check the template, not product approval.

Terminal A, from the repository root:

```sh
cd demo/web-recorder
npm run smoke:serve
```

The test-only fixture serves `http://127.0.0.1:4174`; a page reload resets it.
Terminal B, from the repository root:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
cd web-recorder
npm run demo -- --url http://127.0.0.1:4174 --flow ./examples/smoke-flow.ts --output ./recordings/smoke-ts-1 --viewport 1920x1080 --hold-ms 1500 --revision synthetic-smoke-fixture-v1
mkdir -p ../remotion-editor/public/media ../remotion-editor/out
cp ./recordings/smoke-ts-1/demo.mp4 ../remotion-editor/public/media/recorder-smoke.mp4
```

The flow asserts empty cookies/storage, initial status, a real button click
and resulting status. Inspect the MP4, screenshot and manifest in
`recordings/smoke-ts-1/`. Stop terminal A with Ctrl-C after capture.
For a retake use a new directory, for example `smoke-ts-2`.

## Studio and local 1080p render

After synthetic capture, from the repository root:

```sh
cd demo/remotion-editor
npm run studio
```

Open the printed localhost URL, select `CrisisDemo`, and press Play. Default
props: `examples/smoke.json`. Check before/after status, chapter highlights,
restrained zoom, footer callouts/captions and the smoke disclosure.
Stop Studio with Ctrl-C when finished.

Another terminal, from the repository root:

```sh
cd demo/remotion-editor
npm run render -- out/recorder-smoke-ts-1.mp4 --props examples/smoke.json
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate:format=duration -of json out/recorder-smoke-ts-1.mp4
ffmpeg -nostdin -v error -xerror -i out/recorder-smoke-ts-1.mp4 -f null -
```

Expected for the shipped smoke: **1920×1080, 30 fps, H.264/yuv420p,
7.2 seconds, silent**. Choose a fresh render filename each time; existing
outputs are refused. Play the entire MP4. Format and decode checks do not prove
product behavior, text legibility or a genuine human approval sequence.

## Storyboard, timing and retakes

Edit `local/edit.json` to select finalized files under `public/media/`.
Accepted footage: H.264/yuv420p MP4, or VP8/VP9 WebM with complete duration
metadata. No MOV, H.265, unfinished media, remote URLs, whole-desktop/personal
session footage, recreated product UI or generated success frames.
Missing or too-short assets are errors, never rendered placeholders.

The proposed Onit-inspired **85-second** LOCK-10 cut:

| Video time | Chapter | Asset / evidence to capture |
|---|---|---|
| 00–14 | Collect | `opening.mp4`: operator problem, overview, actual input |
| 14–27 | Collect | `reports.mp4`: contradictory sources and times |
| 27–42 | Understand | `conflict.mp4`: both sources and actual coherence indicator |
| 42–53 | Understand | `picture.mp4`: consistent text/map, visible uncertainty |
| 53–66 | Approve | `review.mp4`: real confirmation and draft review |
| 66–79 | Approve | `approval.mp4`: human action and resulting app wording |
| 79–85 | Approve | `outcome.mp4`: sourced outcome; live replay separate |

These are proposed shots, not verified product capabilities. Never label
approved/queued as delivered if the app does not show delivery.
Reference style: [Onit](https://www.youtube.com/watch?v=S7dDVsOdL4U), a calm
input → explanation → human-control walkthrough, not copied branding.

- `shots` array order is playback order: hard cuts without overlap. Keep
  Collect → Understand → Approve; multiple consecutive shots per chapter work.
- `trimBefore` and `durationInFrames` are integer **30-fps composition frames**,
  regardless of source FPS. `trimBefore: 30` starts one second into the source.
  Duration 90 plays three seconds at real speed. Total seconds = frame sum / 30.
  No automatic looping, hold-last-frame or speed-up. Label skipped waits.
- `title`, `footageLabel` and `chapterTitles` are editorial, not app controls.
  Mode `smoke` preserves the smoke watermark; `demo` preserves the
  synthetic/edited-replay disclosure. Both state that live replay is separate.
- Optional `zoom: {"from": 1, "to": 1.04}` scales the entire contained frame
  inside reserved margins. Only 1–1.04 is allowed; no crop/pan hiding evidence.
  Capture larger real UI text or improve the take for unreadable details.
- Optional `callout` is a short editorial footer note, separate from captions.
  Neither covers footage. Check readability at actual playback size.

From `demo/remotion-editor/`, preview/render the **same** edited props:

```sh
npx remotion studio src/index.ts --no-open --props ./local/edit.json
npm run render -- out/cut-1.mp4 --props ./local/edit.json
```

Edit JSON/source files, not Studio sidebar values: CLI props take priority;
automatic saving of the parsed default props is unavailable.

For a retake, perform the legitimate reset again, capture to a new directory,
copy a newly named asset (for example `collect-take-2.mp4`) and update only the
affected shot's `src` and necessary trim/duration. New asset names avoid stale
preview caches. Reopen Studio, render a fresh filename and inspect causal
continuity. Duration changes shift later shots and require caption/narration
resync. Preserve original takes, manifests and reset notes in ignored storage.

### Optional narration and captions

No TTS, transcription, voice cloning or cloud upload is installed. Supply a
local authorized WAV, MP3 or M4A voice recording with synthetic text:

```json
"narration": {"src": "media/voice.wav", "startFrame": 0, "volume": 0.85}
```

It starts on the global timeline, plays at real speed and must fit completely;
longer audio fails instead of being truncated. Omit it for silence. Source
footage is always muted. Check level, pronunciation and sync before release.

Optional `captions` contains corrected global-frame cues. For example,
`{"from": 30, "to": 90, "text": "Restoration reported; not yet confirmed."}`
is visible on frames 30–89 (exclusive end). Empty, overlapping, reversed or
out-of-range cues fail. Omit captions or use `[]` for none. Text limits: title
64, chapter label 24, callout 85 and caption 110 characters. Check sources,
negation and names against the actual narration/UI.

## Release boundary

Inspect raw and exported motion, sources/timestamps, uncertainty before
confirmation, actual human approval order, audio/caption sync and sensitive
material. A missing capability means changing the shot list or implementing
the product separately, not injecting DOM success, stubbing results or
animating success. Never send an external message just to make a video.
A named teammate must approve the final cut and audience before sharing.

**Synthetic smoke is not the final hackathon video and never replaces the
required live incident replay.** Rehearse that replay separately.
