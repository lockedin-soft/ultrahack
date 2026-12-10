import type { MapContent } from '@/map/map-view';

export type Evidence<T> = { at: string; value: T; source: string };
export type Figure = { label?: string; detail?: string } & (
  | { amount: string; unit?: string }
  | { status: string }
);
export type FigureId = 'load' | 'margin' | 'offshore' | 'imports' | 'shedding' | 'assets' | 'attention';
export type State = 'Out' | 'Earthed' | 'N-0' | 'Degraded' | 'Restored';
export type Incident = {
  id: string;
  name: string;
  since: string;
  phase: Evidence<string>;
  state: State;
  stateAt: string;
  detail?: string;
};
export type Channel = 'Teams' | 'WhatsApp' | 'E-mail' | 'Call' | 'Press' | 'Social';
export type Message = Evidence<{ channel: Channel; lang: string; text: string }>;
export type Attention = Evidence<{ text: string; group: 'Waiting on us' | 'Open actions' | 'Conflicts'; owner?: string; status?: string }>;
export type WaitReport = Evidence<{ text: string; since: string }>;
export type Outdated = Evidence<{ subject: string; recipient: string; wrong: string; right?: string; note?: string }>;
export type Milestone = Evidence<{ label: string; kind: 'Briefing' | 'EECOMM' | 'Press' | 'NCCN' | 'Handover' }>;

export interface WallPicture {
  scenario: { name: string; id: string; date: string; dateLabel: string; start: string; end: string; offset: string };
  now: string;
  figures: Record<FigureId, Figure | undefined>;
  incidents: Incident[];
  map: Pick<MapContent, 'lines' | 'markers'> & { highlights: { id: string; label: string; status: 'alarm' | 'warning' }[] };
  weather: Record<string, Evidence<string> | undefined>;
  warning?: Evidence<string>;
  weatherBulletin?: Evidence<string>;
  attention: Attention[];
  recentWaits: WaitReport[];
  outdated: Outdated[];
  messages: Message[];
  milestones: Milestone[];
  next?: Milestone;
}

export interface WallSource {
  /** Local seconds since midnight on the scenario's date. */
  snapshot(now: number): Promise<WallPicture>;
}
