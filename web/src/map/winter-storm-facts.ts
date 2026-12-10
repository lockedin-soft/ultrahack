import { clock } from './grid-adapter';

export const winterStormScenarioId = 'S1';
const scenarioId = `SYN-2027-${winterStormScenarioId}`;
export const winterStormProjectionId = import.meta.env?.VITE_S1_PROJECTION_ID?.trim() || 'cdc6824a-649e-40da-82fa-1d512f20d54e';
export const winterStormFactsPath = import.meta.env?.VITE_S1_FACTS_PATH?.trim() || '/env/s1/api/facts';
const knownAt = '2027-01-20T00:00:00Z';

export type FactValue = string | number | boolean | null;

type Fact = {
  claim_id: string;
  subject_id: string;
  property: string;
  value: FactValue;
  observed_at: string;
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
    citation?: { record_id: string; quote: string; locator?: string };
    file?: string;
    impact?: string;
    message_id?: string;
    source_available_at?: string | null;
  };
};

export type FactSnapshot = { minute: number; validAt: string; facts: readonly ReportedFact[] };

type FactConflict = {
  id: string;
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

export function reportSource(report: FactEvidence) {
  return report.provenance.attribution?.reported?.trim() || report.source_id;
}

async function requestFacts(validAt: string, signal: AbortSignal, factKey?: string) {
  const query = new URLSearchParams({ scenario_id: scenarioId, projection_id: winterStormProjectionId, valid_at: validAt, known_at: knownAt });
  if (factKey) query.set('fact_key', factKey);
  const response = await fetch(`${winterStormFactsPath}?${query}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) throw new Error('Reports unavailable');
  const body = await response.json();
  if (body.scenario_id !== scenarioId || body.projection_id !== winterStormProjectionId ||
    Date.parse(body.observation_time) !== Date.parse(validAt) || Date.parse(body.knowledge_time) !== Date.parse(knownAt)) {
    throw new Error('Unexpected replay scope');
  }
  return body;
}

export async function readWinterStormSnapshot(date: string, minute: number, signal: AbortSignal): Promise<FactSnapshot> {
  // The exercise is in January, when Brussels uses UTC+01:00.
  const validAt = new Date(`${date}T${clock(minute)}:00+01:00`).toISOString();
  const body = await requestFacts(validAt, signal);
  if (!Array.isArray(body.facts)) throw new Error('Unexpected facts response');
  return { minute, validAt, facts: body.facts };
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
