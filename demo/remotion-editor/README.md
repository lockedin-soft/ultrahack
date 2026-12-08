# Local Remotion editor

This package is the editable local composition in `demo/`, the source of truth for the ultrahack video workflow. Reuse sibling `web-recorder/`; this package does not record a second browser. Dependencies and generated media stay separate from the product workspace.

## License gate

Checked 8 December 2026 against the official [Remotion License](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md), [4.0 terms](https://www.remotion.dev/docs/terms-4-0), and [license FAQ](https://www.remotion.dev/docs/license/faq). This package pins Remotion **4.0.549**. The `/docs/terms` page describes **upcoming 5.0 terms**, not the terms for this pin.

The 4.0 license permits free use by individuals, for-profit organizations with up to 3 employees, non-profits, and non-commercial evaluation. **Do not assume this workspace or its organization qualifies.** A three-person video crew is not the whole organization. Check the actual owning/operating entities, personnel and use case with the owner before production use; seek Remotion clarification for an edge case. The FAQ lists Creators at $25/person/month and Automators at $0.01/render, $100/month minimum for entities that need a Company License. It explicitly includes code calling the render CLI in its automation definition; do not assume a scripted local pipeline is covered by a Creators seat.

The smoke is solely a non-commercial suitability evaluation, not a production deliverable. No purchase, account creation, paid service, cloud renderer or license-eligibility flag is part of this setup. If ongoing use needs a license, stop at evaluation and obtain owner approval. Recheck terms before upgrading Remotion.

## Install

Prerequisites: Node.js **22+**, npm, and FFmpeg (`ffmpeg`/`ffprobe`, with libx264) on PATH for capture and verification. Remotion currently requires **macOS 15+** or supported Linux with its [system dependencies](https://www.remotion.dev/docs/miscellaneous/linux-dependencies); Alpine/nixOS are unsupported. Internet is needed for npm and the initial dedicated Chrome Headless Shell download. No personal Chrome profile or CDP session is used. Linux is documented, not verified here.

From `demo/remotion-editor/`:

```sh
npm ci
npm run browser
mkdir -p public/media out
npm run check
npm test
```

All direct versions and the npm lockfile are pinned. The recorder keeps its independent pinned dependencies. Do not replace its package or lockfile with this one.

## Reproduce the short smoke

Follow [the checkout smoke recipe](../README.md#synthetic-smoke-capture) to generate `public/media/recorder-smoke.mp4` locally with the reused LOCK-7 recorder. No Multica account, attachment or personal browser is required. The fixture is a neutral synthetic button check, not an ultrahack capability. The same 2.4-second source selection is intentionally repeated in three editorial chapters; no ultrahack approval is claimed.

From this directory, preview it with `npm run studio`, select CrisisDemo and press Play. Stop Studio with Ctrl-C when finished.

In another terminal, from the same directory:

```sh
npm run render -- out/recorder-smoke.mp4 --props examples/smoke.json
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate:format=duration -of json out/recorder-smoke.mp4
ffmpeg -nostdin -v error -xerror -i out/recorder-smoke.mp4 -f null -
```

Expected: **1920×1080, 30 fps, H.264/yuv420p, 7.2 seconds**, silent. Render refuses an existing output; choose a fresh filename for each cut. Watch the entire MP4. Confirm the button's before/after state in each repeated take, active chapter changes, zoom, callouts, captions and the smoke disclosure. Synthetic fixture readability does not establish product-text legibility.

The rendered MP4 is a smoke artifact, **not the final hackathon video and not a substitute for the mandatory live incident replay**.

## Real footage handoff

Start the authorized app preview using its own instructions. In sibling `web-recorder/`, use its existing `npm ci`, `npm run demo:browser`, and a trusted caller-authored UI flow. Set `PLAYWRIGHT_BROWSERS_PATH` as in [the checkout guide](../README.md) for both browser installation and recording. For a readable desktop take:

```sh
npm run demo -- --url http://127.0.0.1:5173 --flow ./flow.mjs --output ./recordings/collect-take-1 --viewport 1920x1080 --revision <actual-app-revision>
```

Wait for success: the context closes, `demo.mp4` is finalized, probed and decoded, and `manifest.json` identifies the source. Inspect it before copying `demo.mp4` to this editor's `public/media/`. Retain the original and recorder manifest separately. Other accepted finalized inputs: H.264/yuv420p MP4, or VP8/VP9 WebM with complete duration metadata. No MOV, H.265, unfinished video, remote URLs, whole-desktop/personal-session footage, HTML recreations or generated success frames. Browser-compatible supplied WAV, MP3 or M4A narration is optional. Source audio is always muted; the existing capture workflow remains silent.

Use a fresh synthetic capture context. Browser isolation does not reset backend state: reset through the app's legitimate synthetic workflow and record the actual starting state. Capture real actions, source timestamps, uncertainty and genuine human review. A failed/missing capability changes the storyboard, not the pixels. No external message is sent merely to make a video. Preserve versioned source takes, edited props, narration and caption text for review.

## Edit order and timing

`src/Composition.tsx` is the editable React composition. JSON files are passed through `--props`. Copy `examples/storyboard.json` to an ignored `local/` edit file and supply the named media before preview/render. Missing assets are errors, not placeholders rendered as product evidence.

The proposed Onit-inspired cut is **85 seconds**, based on the revised LOCK-10 research:

| Video time | Chapter | Source file / actual evidence to capture |
|---|---|---|
| 00–14 | Collect | `opening.mp4`: operator problem, overview and real input |
| 14–27 | Collect | `reports.mp4`: contradictory source reports and times |
| 27–42 | Understand | `conflict.mp4`: both sources and actual coherence indicator |
| 42–53 | Understand | `picture.mp4`: consistent text/map, visible uncertainty |
| 53–66 | Approve | `review.mp4`: real confirmation and draft review |
| 66–79 | Approve | `approval.mp4`: human action and resulting app status |
| 79–85 | Approve | `outcome.mp4`: sourced outcome, live replay separate |

These are **proposed shots, not verified product capabilities**. Never label queued/approved as delivered if the app does not show delivery. Adapt unavailable shots rather than simulating them. Reference style: [Onit](https://www.youtube.com/watch?v=S7dDVsOdL4U), a calm input → explanation → human-control walkthrough, not copied branding.

- `shots` array order is playback order. Each shot starts immediately after the previous one; hard cuts, no overlaps, no invented transition states. Keep Collect → Understand → Approve; multiple consecutive shots per chapter are allowed.
- `trimBefore` and `durationInFrames` are integer **30-fps composition frames**, regardless of source FPS. `trimBefore: 30` starts one second into the source. A duration of 90 plays three seconds at real speed. Total runtime is the sum of durations / 30. No automatic looping, hold-last-frame or speed-up. Label any editorially skipped waits in the callout/captions.
- `chapterTitles` changes editorial labels, not app controls. `title` and `footageLabel` describe the cut and provenance. `mode: "smoke"` keeps the smoke watermark; `"demo"` keeps the synthetic/edited-replay disclosure. Every mode states that live replay is separate.
- Optional `zoom: {"from": 1, "to": 1.04}` gently enlarges the **entire contained frame** inside reserved margins. Values outside 1–1.04 are rejected. There is deliberately no crop/pan: sources, timestamps and approval state remain in view. For unreadable detail, capture larger real UI text or improve the take, not an aggressive crop.
- Optional `callout` is a short editorial note in the footer. Captions occupy a separate footer lane. Neither is placed over source footage. Validate readability at actual playback size; the template cannot certify truth or legibility of arbitrary footage.

Preview/render the edited file with the same props and fresh output:

```sh
npx remotion studio src/index.ts --no-open --props ./local/edit.json
npm run render -- out/cut-2.mp4 --props ./local/edit.json
```

### Replace a take

Record the same beat through the existing recorder into a **new output directory** after a legitimate app reset. Copy the finalized MP4 as `public/media/collect-take-2.mp4`; change only the relevant shot's `src` and, if needed, `trimBefore`/duration in `local/edit.json`. Use a new asset name to avoid stale preview caches. Reopen Studio, rerender to a new MP4 and inspect causal continuity. Changing a duration shifts all later shots; update global caption/narration timing. The metadata check refuses a selected range beyond the source end instead of freezing a frame.

### Optional narration and captions

No TTS, transcription, voice cloning or cloud upload is installed. Supply a local, authorized voice recording with synthetic text. Add a top-level object such as:

```json
"narration": {"src": "media/voice.wav", "startFrame": 0, "volume": 0.85}
```

The track starts on the global timeline, plays at real speed and must fit completely; longer audio fails metadata validation rather than being silently truncated. Omit `narration` for silence. Check level and sync by listening before release.

`captions` is an optional ordered array of corrected text cues, not automatic transcription. For example, `{"from": 30, "to": 90, "text": "Restoration reported; not yet confirmed."}` is visible on global frames 30–89. Cue ends are exclusive. Empty, overlapping, reversed or out-of-range cues fail validation. Omit captions or use `[]` for none. Keep title ≤64 characters, chapter labels ≤24, callouts ≤85 and captions ≤110. Correct negation, sources and names against the actual narration/UI.

## Checks and release boundary

```sh
npm run check
npm test
(cd ../web-recorder && npm test)
```

The editor tests cover exact clip order/trims, chapter order, replacement takes, invalid/missing/truncated media, safe zoom/asset inputs, caption ranges and optional narration timing. The recorder's unchanged tests cover isolation, real actions, finalization and failed-flow/output preservation.

Inspect raw and exported motion, not only stills: actual action/result, sources/timestamps, uncertainty before confirmation, human approval order, audio/caption sync and no sensitive material. FFprobe verifies format; FFmpeg verifies full decode; neither proves product behavior. A named teammate must approve the final cut and audience before external sharing. Keep and rehearse the mandatory live replay separately.

API references: [Studio](https://www.remotion.dev/docs/cli/studio), [render CLI](https://www.remotion.dev/docs/cli/render), [OffthreadVideo](https://www.remotion.dev/docs/offthreadvideo), [metadata](https://www.remotion.dev/docs/calculate-metadata), [Html5Audio](https://www.remotion.dev/docs/html5-audio). This local/server-render path uses OffthreadVideo for frame-exact FFmpeg extraction and Html5Audio for supplied browser-compatible audio; no browser-side rendering service is added.
