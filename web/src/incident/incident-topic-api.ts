import { winterStormFactsPath, winterStormProjectionId } from '@/map/winter-storm-facts';

const workbook = 'SYN-2027-S1_Winter_storm_icing/logging/Crisis_Logging_SYN-2027-S1.xlsx';
const scenario = 'SYN-2027-S1';
const api = new URL(winterStormFactsPath, window.location.origin).pathname.replace(/\/[^/]+$/, '');

export const defaultTopicKnowledgeTime = '2027-01-20T00:00';

export type TopicStatus = 'confirmed' | 'unconfirmed' | 'disputed' | 'superseded' | 'retracted';

export type TopicPassage = {
  id: string;
  record_id: string;
  path: string;
  locator: string;
  record_locator: string;
  channel: string;
  source_time: string;
  reporter: string | null;
  role: string | null;
  quote: string;
  start: number;
  end: number;
  status: TopicStatus;
  claim_ids: string[];
};

export type Topic = {
  id: string;
  title: string;
  status: TopicStatus;
  summary: { key: string; text: string; source_id: string; status: TopicStatus }[];
  evidence: TopicPassage[];
  conflicts: { id: string; status: string; claim_ids: string[]; resolution: { reason?: string } | null }[];
};

type Scope = { valid_at: string; known_at: string };
type ReplayResponse = Scope & { scenario_id: string; projection_id: string };

type IncidentIndexEntry = {
  id: string;
  reference: string | null;
  trigger: { path: string; locator: string };
};

export type TopicSnapshot = ReplayResponse & {
  incident_id: string;
  projection_ready: boolean;
  projection_status?: 'not_generated' | 'partial' | 'needs_regeneration' | 'ready';
  topics: Topic[];
};

async function read<T extends ReplayResponse>(path: string, scope: Scope, token: string | undefined, signal: AbortSignal): Promise<T> {
  const params = new URLSearchParams({ scenario_id: scenario, projection_id: winterStormProjectionId, ...scope });
  const response = await fetch(`${api}${path}?${params}`, {
    headers: token ? { Accept: 'application/json', Authorization: `Bearer ${token}` } : { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Incident evidence is unavailable');
  const body: T = await response.json();
  if (body.scenario_id !== scenario || body.projection_id !== winterStormProjectionId ||
    Date.parse(body.valid_at) !== Date.parse(scope.valid_at) || Date.parse(body.known_at) !== Date.parse(scope.known_at)) {
    throw new Error('Unexpected incident replay scope');
  }
  return body;
}

const topicsPath = (id: string) => `/incidents/${encodeURIComponent(id)}/topics`;

export async function readIncidentTopics(tab: string, scope: Scope, token: string | undefined, signal: AbortSignal) {
  const { incidents } = await read<ReplayResponse & { incidents: IncidentIndexEntry[] }>('/incident-topic-incidents', scope, token, signal);
  // Dashboard cards were authored against workbook tabs. The reviewed Offshore trigger
  // singles out that opening even if another incident shares its workbook reference.
  const matches = incidents.filter(({ reference, trigger }) => tab === 'Offshore storm cut-out'
    ? trigger.path === workbook && trigger.locator === "'Offshore storm cut-out'!4:4"
    : reference === `workbook:${workbook}:${tab}`);
  if (matches.length !== 1) return matches.length ? 'ambiguous' : 'unmapped';
  const id = matches[0].id;
  const snapshot = await read<TopicSnapshot>(topicsPath(id), scope, token, signal);
  if (snapshot.incident_id !== id || !Array.isArray(snapshot.topics)) throw new Error('Unexpected incident topics');
  return snapshot;
}

export async function readTopicPassage(snapshot: TopicSnapshot, topicId: string, sourceId: string, token: string | undefined, signal: AbortSignal) {
  const result = await read<ReplayResponse & { incident_id: string; topic_id: string; source: TopicPassage }>(
    `${topicsPath(snapshot.incident_id)}/${encodeURIComponent(topicId)}/sources/${encodeURIComponent(sourceId)}`,
    { valid_at: snapshot.valid_at, known_at: snapshot.known_at }, token, signal,
  );
  if (result.incident_id !== snapshot.incident_id || result.topic_id !== topicId || result.source?.id !== sourceId) {
    throw new Error('Unexpected source passage');
  }
  return result.source;
}
