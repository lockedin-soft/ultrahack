import {mkdir, mkdtemp, rename, rm, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {chromium, expect, type Page} from '@playwright/test';

export interface DemoFlow {
  (page: Page, assertions: {expect: typeof expect}): Promise<void>;
}

export interface RecordOptions {
  url: string;
  output: string;
  drive: DemoFlow;
  viewport?: {width: number; height: number};
  timeout?: number;
  hold?: number;
  revision?: string | null;
}

export const recordDefaults = {
  viewport: {width: 1280, height: 720},
  timeout: 10000,
  hold: 1500,
  revision: null,
} satisfies Required<Pick<RecordOptions, 'viewport' | 'timeout' | 'hold' | 'revision'>>;

interface MediaProbe {
  streams: {codec_type: string; codec_name: string; pix_fmt: string; width: number; height: number}[];
  format: {duration: string};
}

const exec = promisify(execFile);

// Own the whole capture lifetime: fresh context, real UI, close before publishing.
export async function recordWebDemo({
  url, output, drive, viewport = recordDefaults.viewport, timeout = recordDefaults.timeout,
  hold = recordDefaults.hold, revision = recordDefaults.revision,
}: RecordOptions) {
  for (const command of ['ffmpeg', 'ffprobe']) {
    try { await exec(command, ['-version']); }
    catch { throw new Error(`${command} is unavailable; install FFmpeg with libx264 and retry.`); }
  }
  const target = resolve(output);
  await mkdir(resolve(target, '..'), {recursive: true});
  try { await mkdir(target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('Output already exists; choose a fresh --output directory.');
    }
    throw error;
  }
  try {
    const raw = await mkdtemp(join(target, '.capture-'));
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext({viewport, recordVideo: {dir: raw, size: viewport}, acceptDownloads: false});
      context.setDefaultTimeout(timeout);
      context.setDefaultNavigationTimeout(timeout);
      const page = await context.newPage();
      const video = page.video()!; // recordVideo is enabled for this context.
      try {
        const response = await page.goto(url, {waitUntil: 'domcontentloaded'});
        if (response && !response.ok()) throw new Error(`Preview returned HTTP ${response.status()}.`);
        await drive(page, {expect: expect.configure({timeout})});
        if (hold) await page.waitForTimeout(hold); // Viewing time, never a readiness check.
        await page.screenshot({path: join(target, 'final.png')});
      } finally {
        await context.close(); // Finalize before moving or transcoding video.
      }
      await rename(await video.path(), join(target, 'demo.webm'));
    } finally {
      await browser.close();
    }
    await rm(raw, {recursive: true, force: true}); // Discard extra-page recordings.
    const mp4 = join(target, 'demo.mp4');
    await exec('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', join(target, 'demo.webm'),
      '-map', '0:v:0', '-an', '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast',
      '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_type,codec_name,width,height,pix_fmt:format=duration', '-of', 'json', mp4]);
    const metadata = JSON.parse(stdout) as MediaProbe;
    const stream = metadata.streams.find(s => s.codec_type === 'video');
    if (!stream || stream.codec_name !== 'h264' || stream.pix_fmt !== 'yuv420p'
      || metadata.streams.some(s => s.codec_type === 'audio') || !(Number(metadata.format.duration) > 0)) {
      throw new Error('Export is not a nonempty silent H.264/yuv420p video.');
    }
    await exec('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-i', mp4, '-map', '0:v:0', '-f', 'null', '-']);
    const manifest = {
      status: 'recorded', revision, flow_completed: true,
      // Queries/fragments may contain credentials; never copy them to the manifest.
      target: `${new URL(url).origin}${new URL(url).pathname}`,
      viewport, duration_seconds: Number(metadata.format.duration),
      video: {file: 'demo.mp4', codec: stream.codec_name, width: stream.width, height: stream.height},
      raw_video: 'demo.webm', screenshot: 'final.png', recorded_at: new Date().toISOString(),
    };
    await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    return manifest;
  } catch (error) {
    // Only this run's new directory is removed; existing output never enters this block.
    await rm(target, {recursive: true, force: true});
    throw error;
  }
}
