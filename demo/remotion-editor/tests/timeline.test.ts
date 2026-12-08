import {test} from 'node:test';
import assert from 'node:assert/strict';
import smoke from '../examples/smoke.json';
import storyboard from '../examples/storyboard.json';
import {duration, editSchema, timeline, validateMedia} from '../src/timeline';

const original = editSchema.parse(smoke);

test('hard cuts preserve array order and exact frame ranges, including nonzero source trims', () => {
  const edit = structuredClone(original);
  edit.shots[0].trimBefore = 15;
  edit.shots[1].durationInFrames = 30;
  assert.deepEqual(timeline(edit).map(({from, durationInFrames, trimBefore}) => ({from, durationInFrames, trimBefore})), [
    {from: 0, durationInFrames: 72, trimBefore: 15},
    {from: 72, durationInFrames: 30, trimBefore: 0},
    {from: 102, durationInFrames: 72, trimBefore: 0},
  ]);
  assert.equal(duration(edit), 174);
  assert.equal(duration(editSchema.parse(storyboard)), 85 * 30);
});

test('chapter omissions or reversal cannot turn approval into an earlier event', () => {
  for (const shots of [original.shots.toReversed(), original.shots.slice(0, 2),
    [original.shots[0], original.shots[2], original.shots[1]]]) {
    assert.throws(() => editSchema.parse({...original, shots}), /Collect, Understand, Approve|Too small/);
  }
});

test('unsafe assets, fractional/empty trims and cropping zooms are refused', () => {
  for (const src of ['https://example.test/take.mp4', '/take.mp4', '../take.mp4', 'media/../take.mp4', 'media//take.mp4', 'take.mov']) {
    assert.equal(editSchema.safeParse({...original, shots: original.shots.map(shot => ({...shot, src}))}).success, false, src);
  }
  for (const patch of [{trimBefore: -1}, {trimBefore: 0.5}, {durationInFrames: 0}, {zoom: {from: 1, to: 1.05}}]) {
    assert.equal(editSchema.safeParse({...original, shots: [{...original.shots[0], ...patch}, ...original.shots.slice(1)]}).success, false);
  }
});

test('captions use exclusive end frames; overlaps, reversed ranges and overflow fail', () => {
  for (const captions of [[{from: 0, to: 0, text: 'empty'}], [{from: 2, to: 1, text: 'reversed'}],
    [{from: 0, to: 217, text: 'too long'}], [{from: 0, to: 10, text: 'first'}, {from: 9, to: 12, text: 'overlap'}]]) {
    assert.equal(editSchema.safeParse({...original, captions}).success, false);
  }
  assert.equal(editSchema.parse({...original, captions: undefined}).captions.length, 0);
});

test('replacing one take leaves other shots untouched and probes the replacement', async () => {
  const edit = structuredClone(original);
  edit.shots[1].src = 'media/retake-2.mp4';
  edit.shots[1].trimBefore = 30;
  const probed: string[] = [];
  await validateMedia(edit, async src => { probed.push(src); return 5; });
  assert.deepEqual(probed, ['media/recorder-smoke.mp4', 'media/retake-2.mp4']);
  assert.equal(timeline(edit)[2].from, 144);
  assert.equal(edit.shots[0].src, original.shots[0].src);
  assert.equal(edit.shots[2].src, original.shots[2].src);
});

test('trim beyond end, unfinished media and missing files cannot freeze into a success take', async () => {
  await validateMedia(original, async () => 2.4); // Exact source end is allowed.
  for (const seconds of [2.39, Infinity, NaN, 0]) {
    await assert.rejects(validateMedia(original, async () => seconds), /shorter/);
  }
  await assert.rejects(validateMedia(original, async () => { throw new Error('Missing take'); }), /Missing take/);
});

test('optional narration retains start/volume and cannot be silently cut off', async () => {
  const edit = editSchema.parse({...original, narration: {src: 'media/voice.wav', startFrame: 30, volume: 0.8}});
  const probed: string[] = [];
  await validateMedia(edit, async (src, type) => { probed.push(`${type}:${src}`); return type === 'audio' ? 6.2 : 2.4; });
  assert.deepEqual(probed, ['video:media/recorder-smoke.mp4', 'audio:media/voice.wav']);
  await assert.rejects(validateMedia(edit, async (_, type) => type === 'audio' ? 6.3 : 2.4), /truncated/);
  assert.equal(editSchema.safeParse({...original, narration: {...edit.narration, startFrame: 216}}).success, false);
  assert.equal(edit.narration?.volume, 0.8);
});
