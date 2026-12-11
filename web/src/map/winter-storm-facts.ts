import { readSourceDocument, resolveSourceLocation, type SourceCitation } from '@/app/winter-storm/citations';
import { clock } from './grid-adapter';

export const winterStormScenarioId = 'S1';
const scenarioId = `SYN-2027-${winterStormScenarioId}`;
const projectionId = import.meta.env?.VITE_S1_PROJECTION_ID?.trim() || 'cdc6824a-649e-40da-82fa-1d512f20d54e';
const factsPath = import.meta.env?.VITE_S1_FACTS_PATH?.trim() || '/env/s1/api/facts';
const knownAt = '2027-01-20T00:00:00Z';
const unresolvedImport = 'unresolved-import:';

export type FactValue = string | number | boolean | null;

type Fact = {
  claim_id: string;
  subject_id: string;
  property: string;
  value: FactValue;
  observed_at: string;
  source_available_at?: string | null;
  scope?: 'crisis' | 'service_area';
  scope_label?: string | null;
  approximate?: boolean;
};

export type ReportedFact = Fact & { fact_key: string };

export type FactEvidence = {
  id: string;
  subject_id: string;
  property: string;
  value: FactValue;
  source_id: string;
  observed_at: string;
  source_available_at?: string | null;
  provenance: {
    attribution?: { reported?: string | null };
    citation?: { record_id: string; quote: string; locator?: string; path?: string };
    file?: string;
    impact?: string;
    message_id?: string;
    source_available_at?: string | null;
    dashboard_figure?: { label?: string | null };
  };
};

export type PressUpdate = {
  id: string;
  at: string;
  kind: 'release' | 'statement' | 'answer';
  status: 'sent' | 'draft';
  to: string;
  by: string;
  title: string;
  text?: string;
  lang: 'en' | 'nl' | 'fr' | 'de' | null;
};

export type FactSnapshot = {
  minute: number;
  validAt: string;
  facts: readonly ReportedFact[];
  press: readonly PressUpdate[];
};

type FactConflict = {
  id: string;
  kind?: 'trip_time';
  observed_at: string;
  sides: [FactEvidence, FactEvidence];
  resolution: { valid_at: string; operator_id: string; reason: string } | null;
};

export type FactDetail = {
  factKey: string;
  evidence: FactEvidence[];
  conflicts: FactConflict[];
};

const exerciseTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit',
});

export function reportTime(value: string) {
  return exerciseTime.format(new Date(value));
}

export function sourceTime(report: FactEvidence) {
  return report.source_available_at ?? report.provenance.source_available_at;
}

function reportReference(report: FactEvidence) {
  const { citation, file } = report.provenance;
  const fallbackId = report.source_id.startsWith(unresolvedImport) ? report.source_id.slice(unresolvedImport.length) : undefined;
  const recordId = citation?.record_id ?? fallbackId;
  const location = resolveSourceLocation({ path: citation?.path ?? file, recordId, locator: citation?.locator });
  return { ...location, recordId, quote: citation?.quote };
}

export function reportAuthor(report: FactEvidence) {
  return report.provenance.attribution?.reported?.trim() ||
    (report.source_id.startsWith(unresolvedImport) ? undefined : report.source_id);
}

export function reportSource(report: FactEvidence, reference = reportReference(report)) {
  const author = reportAuthor(report);
  if (author) return author;
  const at = reportTime(sourceTime(report) ?? report.observed_at);
  return readSourceDocument({ ...reference, at, label: 'Imported report' }).title;
}

export function reportCitation(report: FactEvidence, at: string): SourceCitation | undefined {
  const reference = reportReference(report);
  if (!reference.path && !reference.quote && !report.provenance.citation?.record_id) return;
  const reporter = reportAuthor(report);
  return { ...reference, at, label: reporter ?? reportSource(report, reference), reporter };
}

export const scenarioTime = (date: string, minute: number) => new Date(`${date}T${clock(minute)}:00+01:00`).toISOString();
export const replayQuery = (validAt: string) => new URLSearchParams({
  scenario_id: scenarioId, projection_id: projectionId, valid_at: validAt, known_at: knownAt,
});
export const matchesReplayScope = (body: { scenario_id: string; projection_id: string }, validAt: string,
                                    observationTime: string, knowledgeTime: string) =>
  body.scenario_id === scenarioId && body.projection_id === projectionId &&
  Date.parse(observationTime) === Date.parse(validAt) && Date.parse(knowledgeTime) === Date.parse(knownAt);

export function incidentReplayPath() {
  const url = new URL(factsPath, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.endsWith('/api/facts')) {
    throw new Error('Incident replay requires a same-origin API path');
  }
  return url.pathname.replace(/\/facts$/, '/incidents');
}

async function requestFacts(validAt: string, signal: AbortSignal, factKey?: string, includePress = false) {
  const query = replayQuery(validAt);
  if (factKey) query.set('fact_key', factKey);
  if (includePress) query.set('include_press', 'true');
  const response = await fetch(`${factsPath}?${query}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) throw new Error('Reports unavailable');
  const body = await response.json();
  if (!matchesReplayScope(body, validAt, body.observation_time, body.knowledge_time)) {
    throw new Error('Unexpected replay scope');
  }
  return body;
}

export async function readWinterStormSnapshot(date: string, minute: number, signal: AbortSignal, includePress = false): Promise<FactSnapshot> {
  // The exercise is in January, when Brussels uses UTC+01:00.
  const validAt = scenarioTime(date, minute);
  const body = await requestFacts(validAt, signal, undefined, includePress);
  if (!Array.isArray(body.facts)) throw new Error('Unexpected facts response');
  return { minute, validAt, facts: body.facts, press: Array.isArray(body.press_updates) ? body.press_updates : [] };
}

export async function readStationEvidence(snapshot: FactSnapshot, subjectRef: string, signal: AbortSignal) {
  const facts = snapshot.facts.filter(({ subject_id }) => subject_id === subjectRef);
  return Promise.all(facts.map(async (fact) => {
    const { evidence } = await readFactDetail(snapshot, fact, signal);
    const report = evidence.find(({ id }) => id === fact.claim_id);
    if (!report) throw new Error('Fact evidence no longer matches the map');
    return report;
  }));
}

async function readFactDetail(snapshot: FactSnapshot, fact: ReportedFact, signal: AbortSignal): Promise<FactDetail> {
  const body = await requestFacts(snapshot.validAt, signal, fact.fact_key);
  if (body.fact_key !== fact.fact_key || body.fact?.claim_id !== fact.claim_id ||
    !Array.isArray(body.evidence) || !Array.isArray(body.conflicts)) {
    throw new Error('Fact detail no longer matches the snapshot');
  }
  return { factKey: fact.fact_key, evidence: body.evidence, conflicts: body.conflicts };
}

export async function readReplayHistory(date: string, endMinute: number, signal: AbortSignal) {
  const snapshot = await readWinterStormSnapshot(date, endMinute, signal);
  const history: FactDetail[] = [];
  // The list exposes current keys. Keyed reads provide their history at the same frozen cutoff.
  const batchSize = 4;
  for (let index = 0; index < snapshot.facts.length; index += batchSize) {
    const batch = snapshot.facts.slice(index, index + batchSize);
    history.push(...await Promise.all(batch.map((fact) => readFactDetail(snapshot, fact, signal))));
  }
  return history;
}
