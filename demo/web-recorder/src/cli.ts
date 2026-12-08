import {parseArgs} from 'node:util';
import {access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {recordDefaults, recordWebDemo, type DemoFlow} from './record-web';

const help = `Record an authorized web UI in an isolated headless browser, then export and verify MP4.
Usage: npm run demo -- --url <http(s)://preview> --flow <flow.ts> --output <new-directory>

Required:
  --url <url>          Running app preview; loopback only unless --allow-remote.
  --flow <path>        Trusted local module exporting a default DemoFlow.
  --output <path>      Fresh artifact directory; existing directories are never overwritten.
Optional:
  --viewport <WxH>     Browser/video size, default ${recordDefaults.viewport.width}x${recordDefaults.viewport.height}.
  --timeout-ms <n>     Each action/navigation/assertion timeout, default ${recordDefaults.timeout}.
  --hold-ms <n>        Final-frame viewing time, default ${recordDefaults.hold}; 0 disables.
  --revision <text>    App revision supplied by caller; omitted means unknown.
  --allow-remote      Explicitly authorize a non-loopback target.
  --help              Show this reference without starting a browser.

Examples:
  npm run demo -- --url http://127.0.0.1:3000 --flow ./local/flow.ts --output ./recordings/run-1
  npm run demo -- --url http://localhost:3000 --flow ./local/flow.ts --output ./recordings/desktop --viewport 1440x900

Outputs: demo.mp4, demo.webm, final.png, manifest.json. Flow contract: ../README.md.`;

const options = {
  url: {type: 'string'}, flow: {type: 'string'}, output: {type: 'string'},
  viewport: {type: 'string', default: `${recordDefaults.viewport.width}x${recordDefaults.viewport.height}`},
  'timeout-ms': {type: 'string', default: String(recordDefaults.timeout)},
  'hold-ms': {type: 'string', default: String(recordDefaults.hold)},
  revision: {type: 'string'}, 'allow-remote': {type: 'boolean', default: false}, help: {type: 'boolean'},
} as const;

function emit(record: Record<string, string | number | null>) {
  for (const [key, value] of Object.entries(record)) console.log(`${key}: ${JSON.stringify(value)}`);
}

function usage(message: string) {
  emit({error: message, help});
  process.exitCode = 2;
}

async function main() {
  let args;
  try { args = parseArgs({options, allowPositionals: false}).values; }
  catch (error) { usage((error as Error).message); return; }
  if (args.help) { console.log(help); return; }
  if (process.argv.length === 2) {
    emit({bin: resolve(process.argv[1]), description: 'Isolated web demo recording and verified silent MP4 export.',
      status: 'No recording requested.', help: 'Run npm run demo -- --help, or provide --url, --flow and --output.'});
    return;
  }
  if (!args.url || !args.flow || !args.output) { usage('--url, --flow and --output are required.'); return; }
  let target: URL;
  try { target = new URL(args.url); }
  catch { usage('--url must be an absolute HTTP(S) URL.'); return; }
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    usage('--url must use HTTP(S) without embedded credentials.'); return;
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) && !args['allow-remote']) {
    usage('Non-loopback target refused; use --allow-remote only for an authorized preview.'); return;
  }
  const size = /^(\d+)x(\d+)$/.exec(args.viewport);
  const timeout = Number(args['timeout-ms']), hold = Number(args['hold-ms']);
  if (!size || Number(size[1]) < 2 || Number(size[2]) < 2 || Number(size[1]) > 4096 || Number(size[2]) > 4096) {
    usage('--viewport must be WxH with each dimension between 2 and 4096.'); return;
  }
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || !Number.isSafeInteger(hold) || hold < 0) {
    usage('--timeout-ms must be a positive integer; --hold-ms must be a nonnegative integer.'); return;
  }
  const flow = resolve(args.flow);
  try { await access(flow); }
  catch { usage('--flow must point to an existing trusted local module.'); return; }
  try {
    const {default: drive}: {default: unknown} = await import(pathToFileURL(flow).href);
    if (typeof drive !== 'function') { usage('--flow must default-export an async function (page, {expect}).'); return; }
    const result = await recordWebDemo({url: args.url, output: args.output, drive: drive as DemoFlow,
      viewport: {width: Number(size[1]), height: Number(size[2])}, timeout, hold,
      revision: args.revision ?? recordDefaults.revision});
    emit({status: result.status, video: resolve(args.output, 'demo.mp4'), duration_seconds: result.duration_seconds,
      revision: result.revision, help: 'Inspect demo.mp4 and final.png for correct behavior and sensitive material before attaching.'});
  } catch (error) {
    const failure = error as NodeJS.ErrnoException;
    const missing = failure.code === 'ERR_MODULE_NOT_FOUND';
    emit({error: missing ? 'Recording dependencies or a flow import are unavailable.' : failure.message.split('\n')[0],
      help: missing ? 'Run npm ci && npm run demo:browser; check imports in --flow. Install FFmpeg separately.'
        : 'Check the preview and flow assertions, then retry with a fresh --output directory.'});
    process.exitCode = 1;
  }
}

await main();
