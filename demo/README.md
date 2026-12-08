# Desktop demo capture and editing

`demo/` is the source of truth for ultrahack's desktop-web video workflow.
It reuses the LOCK-7 recorder and LOCK-11 Remotion composition, with the
LOCK-10 **Collect → Understand → Approve** storyboard. No workspace skill,
Multica attachment or personal browser session is required.

This directory is not an npm workspace of the product. Each tool has its own
pinned dependencies and lockfile. Root install/build commands do not install,
import or bundle these tools. Generated media and local caches are ignored.

- `web-recorder/`: fresh headless Playwright context, real UI actions, finalized
  and verified silent MP4, screenshot and provenance manifest.
- `remotion-editor/`: editable React composition in `src/Composition.tsx`, JSON
  timelines in `examples/`, local Studio preview and 1920×1080/30-fps render.
- [Editor guide](remotion-editor/README.md): storyboard, trims, safe zoom,
  captions, optional supplied narration, replacement takes and license gate.
- [Recorder guide](web-recorder/README.md): flow contract, options and failures.

## Prerequisites and license

Use Node.js 22.12+, npm, FFmpeg and ffprobe on PATH, with the libx264 encoder.
Remotion requires macOS 15+ or a supported Linux distribution with its
[system dependencies](https://www.remotion.dev/docs/miscellaneous/linux-dependencies).
Linux is documented but not verified here. Initial npm/browser downloads need
internet access. Capture/render are local; no cloud renderer or deployment is
configured. Commands below use a POSIX shell.

Remotion **4.0.549** is pinned. Under its [license](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)
and [4.0 terms](https://www.remotion.dev/docs/terms-4-0), free eligibility includes
individuals, for-profit organizations with up to 3 employees, non-profits and
non-commercial evaluation. **Do not assume the owning/operating organizations
qualify based on the video crew's size.** Ineligible entities need a Company
License; the [FAQ](https://www.remotion.dev/docs/license/faq) distinguishes
Creators from Automators and includes scripted render CLI use as automation.
Check the actual entities and use case before production use. This smoke is a
non-commercial suitability evaluation only. No license purchase is authorized.
Recheck terms before upgrades; the general terms page describes upcoming 5.0.

## Clean setup and scoped checks

From the repository root, in a terminal:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
(cd web-recorder && npm ci && npm run demo:browser)
(cd remotion-editor && npm ci && npm run browser)
(cd web-recorder && npm test)
(cd remotion-editor && npm run check && npm test)
```

Keep the same absolute `PLAYWRIGHT_BROWSERS_PATH` for recorder installation,
tests and capture. It points at ignored demo-local storage, not a personal
browser profile. Remotion downloads its own dedicated browser separately.

## Synthetic smoke capture

This standalone fixture tests the pipeline, **not ultrahack behavior**. It has a
neutral button with a visible before/after status. It is not a recreated product
screen, incident dataset or final demo. The export repeats the same 2.4-second
selection in all three editorial chapters to check timing and overlays.

In terminal A, from the repository root:

```sh
cd demo/web-recorder
node examples/smoke-server.mjs
```

The fixture serves only on `http://127.0.0.1:4174`; a page reload resets it.
Leave it running. In terminal B, from the repository root:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
cd web-recorder
npm run demo -- --url http://127.0.0.1:4174 --flow ./examples/smoke-flow.mjs --output ./recordings/smoke-1 --viewport 1920x1080 --hold-ms 1500 --revision synthetic-smoke-fixture-v1
mkdir -p ../remotion-editor/public/media ../remotion-editor/out
cp ./recordings/smoke-1/demo.mp4 ../remotion-editor/public/media/recorder-smoke.mp4
```

The recorder asserts empty cookies/storage, the initial status, a real button
click and the resulting status. It closes the context before export, strips
copied metadata, probes the output and decodes the whole MP4 before success.
Inspect `recordings/smoke-1/demo.mp4`, `final.png` and `manifest.json`.
Stop terminal A with Ctrl-C after capture. Retakes require a **new output
directory** (for example `smoke-2`); existing directories are never overwritten.

## Studio and local 1080p render

After capture, from the repository root:

```sh
cd demo/remotion-editor
npm run studio
```

Open the printed localhost URL, select `CrisisDemo`, and press Play. The default
props are `examples/smoke.json`. Check the status change in each repeated take,
all three chapter highlights, restrained zoom, footer callouts/captions and the
synthetic-smoke disclosure. Stop Studio with Ctrl-C when finished.

In another terminal, from the repository root:

```sh
cd demo/remotion-editor
npm run render -- out/recorder-smoke.mp4 --props examples/smoke.json
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate:format=duration -of json out/recorder-smoke.mp4
ffmpeg -nostdin -v error -xerror -i out/recorder-smoke.mp4 -f null -
```

Expected: **1920×1080, 30 fps, H.264/yuv420p, 7.2 seconds, no audio**. Choose a
fresh render filename each time; existing outputs are refused. Play the entire
MP4 in a browser/video player. FFprobe and a clean decode do not establish
product truth, text readability or a valid human approval sequence.

## Capture the actual application and replace takes

Start the authorized app with its [own run instructions](../README.md).
The current product baseline is an empty workspace, not a working incident
replay; do not claim the proposed storyboard is already available.

Before capture, prepare these inputs in ignored `demo/web-recorder/local/`:

- A trusted `flow.mjs` default-exporting `async (page, {expect})`, using real UI
  locators, starting-state assertions, actions and visible-result assertions.
- A source/reset note: actual app revision, synthetic fixture ID/version,
  starting incident time, legitimate reset/reseed steps and their observed
  result. New browser storage does **not** reset backend or approval state.
- A shot/take name and evidence needed: sources, times, uncertainty and genuine
  human review. Flow code executes locally: never load untrusted modules.

From the repository root, after preparing those inputs:

```sh
cd demo
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
cd web-recorder
npm run demo -- --url http://127.0.0.1:5173 --flow ./local/flow.mjs --output ./recordings/collect-take-1 --viewport 1920x1080 --revision "$(git rev-parse HEAD)"
cp ./recordings/collect-take-1/demo.mp4 ../remotion-editor/public/media/collect-take-1.mp4
cd ../remotion-editor
mkdir -p local
cp examples/storyboard.json local/edit.json
```

The revision command is appropriate when recording this checkout's app. Supply
the actual target revision instead when recording another checkout. Inspect the
raw take and retain its manifest. Edit `local/edit.json` to select finalized
assets under `public/media/`, source trims and durations. The example's 85-second
shot list is a proposal, not generated footage; all selected files must exist
and cover their selected ranges. Short or missing media fails validation.

Preview the edited props explicitly (do not mix them with Studio sidebar edits):

```sh
npx remotion studio src/index.ts --no-open --props ./local/edit.json
npm run render -- out/cut-1.mp4 --props ./local/edit.json
```

For a retake, perform the legitimate reset again, use a new capture directory,
copy a newly named asset (for example `collect-take-2.mp4`), update only the
relevant shot, then preview and render to a fresh filename. Timing changes also
require caption/narration resync. Keep originals and reset/provenance notes.
Use `local/` for private edit files; never commit footage, renders or secrets.

No reset API or incident capability is invented by these tools. Missing product
behavior means changing the shot list or implementing the product separately,
not injecting DOM success, stubbing results or animating a successful action.
Never send an external message just to make a video. A named teammate must
approve the final cut and audience before sharing.

**Synthetic smoke is not the final hackathon video and never replaces the
required live incident replay.** Rehearse that replay separately.
