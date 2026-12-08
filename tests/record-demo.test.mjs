import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, writeFile, readFile, readdir, mkdir, cp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../tools/demo/record.mjs', import.meta.url));
let scratch, server, url, flow;
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'demo-recorder-test-'));
  // Ephemeral recorder acceptance surface, not a shipped app or incident dataset.
  server = createServer((request, response) => {
    if (request.url === '/unavailable') { response.writeHead(503).end('Unavailable'); return; }
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html><meta charset="utf-8"><title>Recorder verification</title>
      <main style="font:24px system-ui;padding:40px"><h1>Recorder verification</h1>
      <label>Title <input id="title"></label><button onclick="document.querySelector('[role=status]').textContent='Saved: '+document.querySelector('input').value">Save</button>
      <p role="status">Unsaved</p></main>`);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}`;
  flow = join(scratch, 'flow.mjs');
  await writeFile(flow, `export default async (page, {expect}) => {
    expect(await page.context().cookies()).toEqual([]);
    await expect(page.getByRole('status')).toHaveText('Unsaved');
    await page.getByLabel('Title').fill('Recorder verification');
    await page.getByRole('button', {name:'Save', exact:true}).click();
    await expect(page.getByRole('status')).toHaveText('Saved: Recorder verification');
  };`);
});
after(async () => {
  if (server) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
  if (scratch) await rm(scratch, {recursive: true, force: true});
});
async function invoke(args) {
  try { const result = await exec(process.execPath, [cli, ...args]); return {...result, code: 0}; }
  catch (error) { return {stdout: error.stdout, stderr: error.stderr, code: error.code}; }
}
const argsFor = name => ['--url', url, '--flow', flow, '--output', join(scratch, name), '--hold-ms', '80'];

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
    const args = argsFor('unsafe');
    args[1] = target;
    assert.equal((await invoke(args)).code, 2);
  }
});
test('invalid viewport and time limits fail before capture', async () => {
  for (const [option, value] of [['--viewport', 'bad'], ['--viewport', '0x720'], ['--viewport', '9000x720'], ['--timeout-ms', '0'], ['--hold-ms', '-1'], ['--hold-ms', 'NaN']]) {
    assert.equal((await invoke([...argsFor('bad-options'), option, value])).code, 2);
  }
});
test('missing flow and a module without the required export fail as usage errors', async () => {
  const args = argsFor('bad-flow');
  args[3] = join(scratch, 'missing.mjs');
  assert.equal((await invoke(args)).code, 2);
  args[3] = join(scratch, 'not-a-flow.mjs');
  await writeFile(args[3], 'export const value = 42;');
  assert.equal((await invoke(args)).code, 2);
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
  const args = [...argsFor('success'), '--viewport', '801x601', '--revision', 'app-test-revision'];
  args[1] = url + '/?private-query=not-a-real-secret#private-fragment';
  const result = await invoke(args);
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const output = join(scratch, 'success');
  const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'));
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
  const failFlow = join(scratch, 'fail.mjs');
  await writeFile(failFlow, `export default async (page, {expect}) => {
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByRole('status')).toHaveText('Wrong outcome');
  };`);
  const args = [...argsFor('failed'), '--timeout-ms', '150'];
  args[3] = failFlow;
  assert.equal((await invoke(args)).code, 1);
  assert.ok(!(await readdir(scratch)).includes('failed'));
});
test('unavailable previews cannot publish successful demo artifacts', async () => {
  const args = argsFor('unavailable');
  args[1] += '/unavailable';
  const result = await invoke(args);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /HTTP 503/);
  assert.ok(!(await readdir(scratch)).includes('unavailable'));
});
