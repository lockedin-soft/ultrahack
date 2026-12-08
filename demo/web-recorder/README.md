# Web demo recorder

For ultrahack, record desktop web only. Mobile adaptation, mobile-specific checks, emulation, screenshots and demos are out of scope.

This is the validated LOCK-7 recorder reused in `demo/`. It records an existing authorized web app; it does not create product data. The separate `examples/smoke-server.mjs` fixture exists only to check the pipeline without a running product. Start with [the checkout guide](../README.md).

## Setup once, reuse per task

Requires Node.js 22+ and FFmpeg (`ffmpeg` and `ffprobe`, including libx264) on PATH.

From `demo/web-recorder/`:

```sh
export PLAYWRIGHT_BROWSERS_PATH="$(cd .. && pwd)/.cache/playwright"
npm ci
npm run demo:browser
```

Dependencies are pinned. Use the same `PLAYWRIGHT_BROWSERS_PATH` for installation, tests and capture. Reuse the ignored local cache instead of reinstalling for each recording.

## Capture

Start the target app with its own run instructions. Put a trusted ES module in task-local scratch space that default-exports an async function `(page, {expect})`. It receives a Playwright Page already navigated to the target URL and retrying assertions. Use the actual app's locators and exact visible outcomes; reuse a focused UI test when possible. Do not copy test-runner wrappers or browser/context creation into the callback.

```sh
npm run demo -- --url http://127.0.0.1:5173 --flow ./flow.mjs --output ./recordings/run-1 --revision <app-revision>
```

The revision must identify the target app, not this tooling package. Omit it if unknown. The flow is executable local code: never run an untrusted downloaded module.

Use role/test-id locators, check the starting state, act through the UI and assert the resulting state. Use locator/assertion waits for readiness; viewing holds only make the footage readable. Do not mutate application state or add fake controls to make a demonstration appear successful. Do not build a sample app or dataset instead of recording the actual feature.

`npm run demo -- --help` lists all options. Viewport defaults to 1280x720; `--viewport 1440x900` sets a larger desktop layout. `--timeout-ms 10000` is a per-action/navigation/assertion limit, not a whole-flow deadline. `--hold-ms 1500` holds the final frame; 0 disables it. Non-loopback targets require `--allow-remote` and actual authorization.

For faster locator authoring, optionally install full Chromium once with `npx playwright install chromium` and run `npx playwright codegen <authorized-preview>`. Use the separate clean browser, not a personal profile. Copy only real actions/assertions into the callback.

## Artifacts and failure behavior

Each run requires a fresh output directory. Successful runs produce `demo.mp4` (silent H.264/yuv420p), `demo.webm`, `final.png`, and `manifest.json` with the supplied app revision, target without query/fragment, viewport and actual dimensions/duration. The context closes before video publication. Export strips copied metadata; the MP4 is probed and decoded before success. Odd viewport dimensions round down by one pixel for H.264.

Navigation, assertion or export failure returns nonzero and removes partial artifacts from that newly-created output directory. Existing directories are never overwritten/deleted. Usage errors return 2; runtime/flow errors return 1. CLI stdout uses compact TOON scalar records.

The capture retains one main page; extra page recordings are discarded. Authenticated/prepared contexts and multi-window capture need a task-local direct Playwright flow with explicit authorization and inspection of every captured surface. No personal profile or CDP session is used. App actions can have real effects: use an authorized preview/test account. Never record credentials or private data. Metadata removal does not redact on-screen information.

Inspect the actual clip and screenshot, then share the MP4 through the work item's supported attachment mechanism with the target app revision, demonstrated outcome and checks. Keep generated recordings, local flows and private inputs in ignored directories. Product build/runtime paths do not import this package.

## Verify the tool

```sh
npm test
```

The focused checks use a temporary neutral form solely to validate the recorder: real UI actions, isolated context, failed assertions/navigation, output preservation, argument validation and valid final media. Do not present these test recordings as implementation evidence for a product feature.

This checkout workflow covers desktop web only, not CLI/TUI, native desktop or personal-browser capture.
