import type { FactValue } from '@/map/winter-storm-facts';

export type AnalysisSource = { path?: string | null; locator?: string | null; quote?: string; reported_at?: string | null };
export type AnalysisRow = {
  id: string;
  label: string;
  detail?: string;
  value?: FactValue;
  at?: string;
  as_of?: string;
  available_at?: string | null;
  property?: string;
  unit?: string | null;
  fact_key?: string;
  claim_id?: string;
  scope?: string;
  approximate?: boolean;
  asset_ids?: string[];
  source?: AnalysisSource | null;
  current?: boolean;
  retracted_at?: string | null;
  conflicts?: { id: string; resolved: boolean }[];
};
export type AnalysisReference = Pick<AnalysisRow, 'id' | 'label' | 'source'> & {
  tool: string;
  read_at: string;
  count_basis?: {
    count: number;
    cited: number;
    total_sources: number;
    sources: AnalysisSource[];
  };
};
export type AnalysisView = {
  kind: 'timeline' | 'table' | 'map' | 'metrics' | 'bar_chart' | 'comparison';
  title: string;
  rows: AnalysisRow[];
};
export type AnalysisResult = {
  scenario_id: string;
  projection_id: string;
  playhead: string;
  known_at: string;
  answer: string;
  answer_reference_ids: string[];
  references: AnalysisReference[];
  views: AnalysisView[];
  sources: (AnalysisSource & { id: string })[];
  trace: { tool: string; at: string; rows: number; truncated: boolean }[];
};

export async function analyze(question: string, playhead: string, previousQuestions: string[],
                              accessToken: string | undefined, signal: AbortSignal): Promise<AnalysisResult> {
  const response = await fetch('/api/analysis', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ question, playhead, previous_questions: previousQuestions }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.detail === 'string' ? result.detail : 'The investigation could not run. Try again.');
  }
  if (result?.scenario_id !== 'SYN-2027-S1' || result.playhead !== playhead ||
      typeof result.answer !== 'string' || !Array.isArray(result.views) || !Array.isArray(result.references) ||
      !Array.isArray(result.answer_reference_ids) || !Array.isArray(result.trace)) {
    throw new Error('Analysis returned an unexpected replay scope.');
  }
  return result;
}
