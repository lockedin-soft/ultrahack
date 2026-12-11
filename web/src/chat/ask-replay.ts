import { analyze } from '@/analysis/analysis-api';
import { reportTime } from '@/map/winter-storm-facts';
import type { SourceCitation } from '@/app/winter-storm/citations';
import type { TextAnswer } from './ChatPanel';

export async function askReplay(
  question: string, playhead: string, previousQuestions: string[], accessToken: string | undefined, signal: AbortSignal,
): Promise<TextAnswer> {
  const result = await analyze(question, playhead, previousQuestions, accessToken, signal);
  const cited = new Set(result.answer_reference_ids);
  const sources: Record<string, SourceCitation> = {};
  for (const { id, label, source, read_at } of result.references) {
    if (!source || !cited.has(id)) continue;
    sources[id] = {
      label,
      at: source.reported_at ? reportTime(source.reported_at) : read_at,
      visibleThrough: read_at,
      path: source.path ?? undefined,
      locator: source.locator ?? undefined,
      quote: source.quote,
    };
  }

  const inline = new Set<string>();
  const sentences = result.answer.split(/(\[R\d+\])/g).map((text) => {
    const id = text.slice(1, -1);
    if (!/^\[R\d+\]$/.test(text)) return { text, refs: [] };
    if (!Object.hasOwn(sources, id)) return { text: '', refs: [] };
    inline.add(id);
    return { text: '', refs: [id] };
  });
  const remaining = Object.keys(sources).filter((id) => !inline.has(id));
  if (remaining.length) sentences.push({ text: '', refs: remaining });
  return { sentences, sources };
}
