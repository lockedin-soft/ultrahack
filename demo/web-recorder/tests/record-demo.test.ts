import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer, type Server} from 'node:http';
import {mkdtemp, writeFile, readFile, readdir, mkdir, cp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import type {recordWebDemo} from '../src/record-web';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const saveFlow = fileURLToPath(new URL('./fixtures/save-flow.ts', import.meta.url));
const failedFlow = fileURLToPath(new URL('./fixtures/failed-flow.ts', import.meta.url));
const invalidFlow = fileURLToPath(new URL('./fixtures/invalid-flow.ts', import.meta.url));
let scratch: string, server: Server, url: string;

before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'demo-recorder-test-'));
  // Ephemeral recorder acceptance surface, not a product screen or incident dataset.
  server = createServer((request, response) => {
    if (request.url === '/unavailable') { response.writeHead(503).end('Unavailable'); return; }
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html><meta charset="utf-8"><title>Recorder verification</title>
      <main style="font:24px system-ui;padding:40px"><h1>Recorder verification</h1>
      <label>Title <input id="title"></label><button onclick="document.querySelector('[role=status]').textContent='Saved: '+document.querySelector('input').value">Save</button>
      <p role="status">Unsaved</p></main>`);
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, '127.0.0.1', listening.resolve);
  await listening.promise;
  const address = server.address();
  assert(address && typeof address !== 'string');
  url = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    const closed = Promise.withResolvers<void>();
    server.closeAllConnections();
    server.close(() => closed.resolve());
    await closed.promise;
  }
  if (scratch) await rm(scratch, {recursive: true, force: true});
});

function invoke(args: string[]) {
  const {promise, resolve: done} = Promise.withResolvers<{
    stdout: string; stderr: string; code: number | string | null | undefined;
  }>();
  execFile(process.execPath, ['--import', 'tsx', cli, ...args], (error, stdout, stderr) => {
    done({stdout, stderr, code: error ? error.code : 0});
  });
  return promise;
}

interface TestArgs {
  target?: string;
  flow?: string;
  viewport?: string;
  timeout?: string;
  hold?: string;
  revision?: string;
}

function argsFor(name: string, args: TestArgs = {}) {
  return ['--url', args.target ?? url, '--flow', args.flow ?? saveFlow, '--output', join(scratch, name),
    '--viewport', args.viewport ?? '800x600', '--timeout-ms', args.timeout ?? '1000',
    '--hold-ms', args.hold ?? '80', '--revision', args.revision ?? 'test-fixture'];
}

test('help and home need no target or recording', async () => {
  const help = await invoke(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /--viewport/);
  const home = await invoke([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /No recording requested/);
});

test('unknown flags, missing arguments and positionals fail with usage exit 2', async () => {
  for (const args of [['--typo'], ['unexpected'], ['--url', url]]) {
    const result = await invoke(args);
    assert.equal(result.code, 2);
    assert.match(result.stdout, /error:/);
    assert.match(result.stdout, /--flow/);
  }
});

test('remote targets, embedded credentials and non-HTTP schemes fail before capture', async () => {
  for (const target of ['https://example.invalid', 'http://user:password@localhost', 'file:///index.html']) {
    assert.equal((await invoke(argsFor('unsafe', {target}))).code, 2);
  }
});

test('invalid viewport and time limits fail before capture', async () => {
  for (const args of [{viewport: 'bad'}, {viewport: '0x720'}, {viewport: '9000x720'},
    {timeout: '0'}, {hold: '-1'}, {hold: 'NaN'}]) {
    assert.equal((await invoke(argsFor('bad-options', args))).code, 2);
  }
});

test('missing flow and a module without the required export fail as usage errors', async () => {
  for (const flow of [join(scratch, 'missing.ts'), invalidFlow]) {
    assert.equal((await invoke(argsFor('bad-flow', {flow}))).code, 2);
  }
});

test('existing output is never overwritten or removed', async () => {
  const output = join(scratch, 'existing');
  await mkdir(output);
  await writeFile(join(output, 'keep.txt'), 'existing work');
  const result = await invoke(argsFor('existing'));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /already exists/);
  assert.equal(await readFile(join(output, 'keep.txt'), 'utf8'), 'existing work');
});

test('real actions export a decodable silent MP4, final screenshot and truthful metadata', async () => {
  const result = await invoke(argsFor('success', {viewport: '801x601', revision: 'app-test-revision',
    target: url + '/?private-query=not-a-real-secret#private-fragment'}));
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const output = join(scratch, 'success');
  const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8')) as Awaited<ReturnType<typeof recordWebDemo>>;
  assert.equal(manifest.status, 'recorded');
  assert.equal(manifest.revision, 'app-test-revision');
  assert.equal(manifest.target, url + '/');
  assert.ok(manifest.duration_seconds > 0);
  assert.deepEqual(manifest.video, {file: 'demo.mp4', codec: 'h264', width: 800, height: 600});
  assert.deepEqual((await readdir(output)).sort(), ['demo.mp4', 'demo.webm', 'final.png', 'manifest.json']);
  assert.deepEqual([...((await readFile(join(output, 'final.png'))).subarray(0, 8))], [137, 80, 78, 71, 13, 10, 26, 10]);
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,codec_type,pix_fmt', '-of', 'json', join(output, 'demo.mp4')]);
  assert.deepEqual(JSON.parse(stdout).streams, [{codec_name: 'h264', codec_type: 'video', pix_fmt: 'yuv420p'}]);
  await exec('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-i', join(output, 'demo.mp4'), '-f', 'null', '-']);
  if (process.env.DEMO_TEST_ARTIFACTS) await cp(output, resolve(process.env.DEMO_TEST_ARTIFACTS), {recursive: true, errorOnExist: true, force: false});
});

test('failed visible-outcome assertions remove partial artifacts and return nonzero', async () => {
  const result = await invoke(argsFor('failed', {flow: failedFlow, timeout: '150'}));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /error:/);
  assert.ok(!(await readdir(scratch)).includes('failed'));
});

test('unavailable previews cannot publish successful demo artifacts', async () => {
  const result = await invoke(argsFor('unavailable', {target: url + '/unavailable'}));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /HTTP 503/);
  assert.ok(!(await readdir(scratch)).includes('unavailable'));
});
