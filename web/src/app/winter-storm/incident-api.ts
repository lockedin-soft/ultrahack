import { incidentReplayPath, matchesReplayScope, replayQuery, scenarioTime } from '@/map/winter-storm-facts';
import type { StateKey } from '@/incident/model';

type Evidence = { record_id: string | null; path: string; locator: string; quote: string };
type BackendReport = {
  id: string;
  available_at: string;
  occurred_at: string | null;
  actor: string;
  action: 'impact' | 'update' | 'close' | 'observe' | 'unclear';
  kind: string;
  subjects: string[];
  outage_stations: string[];
  restores_supply: boolean;
  evidence: Evidence;
};
export type WorkbookAction = {
  id: string;
  recorded_at: string;
  title: string;
  owner: string | null;
  reported_status: 'open' | 'in_progress' | 'prepared' | 'completed' | null;
  reported_status_text: string | null;
  closed_at: string | null;
  scope: 'incident' | 'crisis' | 'unassigned';
};
type BackendPerson = {
  id: string;
  name: string | null;
  role: string | null;
  team: string | null;
  organisation: string | null;
  first_seen_at: string;
  on_site: boolean | null;
  assignments?: { text: string }[];
};
type BackendSite = {
  title: string;
  groups: {
    id: string;
    label: string;
    nodes: {
      id: string;
      label: string;
      states: { at: string; available_at: string; state: StateKey; status: string; detail?: string }[];
    }[];
  }[];
  links: [string, string][];
};
export type BackendIncident = {
  id: string;
  title: string;
  subjects: string[];
  trigger: BackendReport;
  reports: BackendReport[];
  phase_markers: { at: string; available_at: string; state: 'at_risk' | 'out' | 'restored'; text: string }[];
  closed_at: string | null;
  closure: BackendReport | null;
  actions?: WorkbookAction[];
  people?: BackendPerson[];
  site?: BackendSite | null;
};
export type IncidentSnapshot = {
  minute: number;
  incidents: BackendIncident[];
  crisis_actions: WorkbookAction[];
  unassigned_actions: WorkbookAction[];
};

export async function readIncidents(date: string, minute: number, signal: AbortSignal, accessToken?: string): Promise<IncidentSnapshot> {
  const validAt = scenarioTime(date, minute);
  const headers: HeadersInit = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await fetch(`${incidentReplayPath()}?${replayQuery(validAt)}`, {
    headers, signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) throw new Error('Incidents unavailable');
  const body = await response.json();
  if (!matchesReplayScope(body, validAt, body.valid_at, body.known_at) || !Array.isArray(body.incidents)) {
    throw new Error('Unexpected incident replay scope');
  }
  return {
    minute, incidents: body.incidents,
    crisis_actions: Array.isArray(body.crisis_actions) ? body.crisis_actions : [],
    unassigned_actions: Array.isArray(body.unassigned_actions) ? body.unassigned_actions : [],
  };
}

export const incidentReportNames = {
  'c-trap': 'C-trap-report.pdf',
  'shift-handover': 'shift-handover-report.pdf',
} as const;

export async function readIncidentReport(
  type: keyof typeof incidentReportNames, date: string, minute: number, signal: AbortSignal, accessToken?: string,
): Promise<Blob> {
  const headers: HeadersInit = { Accept: 'application/pdf' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const query = replayQuery(scenarioTime(date, minute));
  query.set('report_type', type);
  const response = await fetch(`${incidentReplayPath()}?${query}`, {
    headers, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'application/pdf') {
    throw new Error('Incident report unavailable');
  }
  return response.blob();
}
