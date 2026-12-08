import {z} from 'zod';

export const FPS = 30;
export const chapters = ['collect', 'understand', 'approve'] as const;
const frame = z.number().int().nonnegative();
const text = (max: number) => z.string().trim().min(1).max(max);
const asset = (extension: string) => z.string().regex(
  new RegExp(`^[a-zA-Z0-9][a-zA-Z0-9_ /.-]*\\.(${extension})$`),
  'Use a relative public/ asset path, not a URL or absolute path',
).refine(path => path.split('/').every(part => part && part !== '.' && part !== '..'), 'Invalid asset path');

const shotSchema = z.object({
  chapter: z.enum(chapters),
  src: asset('mp4|webm'),
  trimBefore: frame,
  durationInFrames: frame.min(1),
  callout: text(85).optional(),
  zoom: z.object({from: z.number().min(1).max(1.04), to: z.number().min(1).max(1.04)}).strict().optional(),
}).strict();

export const editSchema = z.object({
  mode: z.enum(['smoke', 'demo']),
  title: text(64),
  footageLabel: text(100),
  chapterTitles: z.object({collect: text(24), understand: text(24), approve: text(24)}).strict(),
  shots: z.array(shotSchema).min(3),
  narration: z.object({src: asset('wav|mp3|m4a'), startFrame: frame, volume: z.number().min(0).max(1)}).strict().optional(),
  captions: z.array(z.object({from: frame, to: frame.min(1), text: text(110)}).strict()).default([]),
}).strict().superRefine((edit, ctx) => {
  const issue = (message: string) => ctx.addIssue({code: z.ZodIssueCode.custom, message});
  const order = edit.shots.map(shot => chapters.indexOf(shot.chapter));
  if (chapters.some((_, i) => !order.includes(i)) || order.some((value, i) => i > 0 && value < order[i - 1])) {
    issue('Include Collect, Understand, Approve in that order; multiple shots per chapter are allowed');
  }
  const total = edit.shots.reduce((sum, shot) => sum + shot.durationInFrames, 0);
  if (edit.narration && edit.narration.startFrame >= total) issue('Narration must start within the timeline');
  for (const [i, caption] of edit.captions.entries()) {
    if (caption.to <= caption.from || caption.to > total) issue('Caption range must be nonempty and inside the timeline');
    if (i > 0 && caption.from < edit.captions[i - 1].to) issue('Captions must be ordered and must not overlap');
  }
});

export type Edit = z.infer<typeof editSchema>;
export type Shot = Edit['shots'][number];

export function timeline(edit: Edit) {
  let from = 0;
  return edit.shots.map(shot => {
    const entry = {...shot, from};
    from += shot.durationInFrames;
    return entry;
  });
}

export function duration(edit: Edit) {
  return edit.shots.reduce((sum, shot) => sum + shot.durationInFrames, 0);
}

// Probe once per unique asset; reject missing/truncated takes rather than freezing a success frame.
export async function validateMedia(edit: Edit, probe: (src: string, type: 'video' | 'audio') => Promise<number>) {
  const sources = [...new Set(edit.shots.map(shot => shot.src))];
  const lengths = new Map(await Promise.all(sources.map(async src => [src, await probe(src, 'video')] as const)));
  for (const shot of edit.shots) {
    const seconds = lengths.get(shot.src)!;
    if (!Number.isFinite(seconds) || (shot.trimBefore + shot.durationInFrames) / FPS > seconds + 0.001) {
      throw new Error(`Take ${shot.src} is shorter than its selected range; fix the trim or replace the take`);
    }
  }
  if (edit.narration) {
    const seconds = await probe(edit.narration.src, 'audio');
    if (!Number.isFinite(seconds) || seconds <= 0 || edit.narration.startFrame / FPS + seconds > duration(edit) / FPS + 0.001) {
      throw new Error('Narration would be truncated; shorten it or extend the edit');
    }
  }
}
