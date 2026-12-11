/*
  The crisis and incident view model, and how to read it at one moment of the crisis clock.
  Every fact carries the time it became known (`at`), so every screen can be
  replayed: the Dashboard and an incident show only what was known at the clock's time.
  Components take everything through props; the data comes from app/winter-storm/.
*/
import type { AssetState } from '@/map/grid-adapter';
import type { SourceCitation } from '@/app/winter-storm/citations';

/** A local exercise time or an ISO timestamp with an offset for dated incidents. */
export type Clock = string;
export type StateKey = AssetState | 'normal' | 'unknown';
export type Lang = 'en' | 'nl' | 'fr';

/** Where an entry came from. It picks the icon in the log. */
export type SourceKind = 'log' | 'action' | 'chat' | 'call' | 'email' | 'transcript' | 'note' | 'social' | 'press';

export type LogEntry = {
  id: string;
  at: Clock;
  /** In English. */
  title: string;
  /** The text as written, when it was not in English. */
  original?: string;
  lang?: Lang;
  /** Who or what reported it, for example "CCNO · logging" or "WhatsApp · Elia - Brandweer E40 Nevele". */
  source: string;
  citation?: SourceCitation;
  sender?: string;
  kind: SourceKind;
  /** A logged fact that another source reports differently. */
  disputed?: boolean;
  /** A row hidden in the logging workbook. */
  hidden?: boolean;
};

/** The status of an action in the workbook's ACTIES list: open, in progress ("ongoing", "en cours") or prepared. Closing is `closedAt`. */
export type ActionStatus = 'open' | 'in-progress' | 'prepared' | 'unknown';

export type IncidentAction = {
  id: string;
  at: Clock;
  title: string;
  scope: 'incident' | 'crisis' | 'unassigned';
  /** The crisis cell that owns it. */
  owner: string;
  status: ActionStatus | 'completed';
  closedAt?: Clock;
  /** The status as written in the workbook, for example "en cours" or "closed 17:30". */
  logged?: string;
  due?: string;
  detail?: string;
};

export type Person = {
  id: string; name: string; role: string; team: string; organisation: string;
  onSite: boolean | null; firstAt: Clock; assignment?: string;
};

export type ConflictReport = { value: string; source: string; at: Clock; citation?: SourceCitation };
/** A report that arrives after the conflict was raised. It backs one of the two versions; one that contradicts the resolution reopens it. */
export type LaterReport = ConflictReport & { version: 0 | 1 };
export type IncidentConflict = {
  id: string;
  subject: string;
  property: string;
  /** The two versions that disagree. The conflict is raised when both are known. */
  reports: readonly [ConflictReport, ConflictReport];
  openedAt?: Clock;
  backend?: true;
  later?: readonly LaterReport[];
  impact?: string;
  suggestion?: string;
  resolvedAt?: Clock;
  resolution?: string;
  /** The room lead who resolved it. */
  resolvedBy?: string;
};

export type NodeState = { at: Clock; state: StateKey; status: string; detail?: string };
export type SiteNode = {
  id: string;
  label: string;
  /** A short code at the top right, for example "TR2" or "BB1". */
  code?: string;
  /** The node's state over time. Before the first entry the node shows its first state. */
  states: readonly NodeState[];
  /** A line that leaves the site from this node, drawn as a leader with this label. */
  exit?: string;
};
export type SiteGroup = { id: string; label: string; nodes: readonly SiteNode[] };
export type SiteSchema = {
  title: string;
  subtitle?: string;
  /** Left to right in the direction of the power flow. */
  groups: readonly SiteGroup[];
  /** A row under the main groups: utilities, safety, people and kit on site. */
  utilities?: SiteGroup;
  /** Connections between nodes, drawn as right-angled lines. */
  links: readonly (readonly [string, string])[];
};

/** What the crisis team told the press: a press release, a statement sent to an agency, or an answer to a journalist. */
export type ExternalMessage = {
  id: string;
  at: Clock;
  kind: 'release' | 'statement' | 'answer';
  /** A draft was written but not sent. */
  status: 'sent' | 'draft';
  /** Who received it: "All media", "Belga" or an outlet. */
  to: string;
  /** Who sent or said it. */
  by: string;
  title: string;
  text?: string;
  lang: Lang | 'de' | null;
};

export type Figure = { label: string; points: readonly { at: Clock; value: string }[]; note?: string };
export type Phase = { at: Clock; state: StateKey; text: string };

export type Incident = {
  id: string;
  /** The tab in the logging workbook. */
  tab?: string;
  number: number;
  title: string;
  location?: string;
  region?: 'North' | 'South' | 'National';
  kind: 'line' | 'substation' | 'system';
  description: string;
  /** Assets of the map scenario that belong to this incident, by circuit ID or station name. */
  mapAssets: readonly string[];
  phases: readonly Phase[];
  /** When the logging tab was marked green (solved). */
  solvedAt?: Clock;
  figures: readonly Figure[];
  log: readonly LogEntry[];
  actions: readonly IncidentAction[];
  conflicts: readonly IncidentConflict[];
  people: readonly Person[];
  site: SiteSchema | null;
};

export type Crisis = {
  id: string;
  scenarioId: string;
  title: string;
  date: string;
  timeZone: string;
  start: Clock;
  end: Clock;
  /** The moment the screens open at. */
  initial: Clock;
  figures: readonly Figure[];
  incidents: readonly Incident[];
  /** Actions that belong to no single incident. */
  actions: readonly IncidentAction[];
  conflicts: readonly IncidentConflict[];
  log: readonly LogEntry[];
  /** Messages sent to the press. */
  external: readonly ExternalMessage[];
};

/* ───── time ───── */

const LOCAL_CLOCK = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/;
const OFFSET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/;

/** Seconds after exercise midnight, or Unix seconds for dated incidents. */
export function seconds(clock: Clock) {
  const local = LOCAL_CLOCK.exec(clock);
  if (local) return Number(local[1]) * 3600 + Number(local[2]) * 60 + Number(local[3] ?? 0);
  return OFFSET_TIMESTAMP.test(clock) ? Date.parse(clock) / 1000 : NaN;
}
export const clockOf = (s: number, withSeconds = false) => {
  const v = Math.max(0, Math.floor(s));
  const parts = [Math.floor(v / 3600), Math.floor(v / 60) % 60, ...(withSeconds ? [v % 60] : [])];
  return parts.map((p) => String(p).padStart(2, '0')).join(':');
};
export const known = (at: Clock, now: number) => seconds(at) <= now;

/** hh:mm:ss for a number of seconds. */
export const formatElapsed = (s: number) => clockOf(s, true);

export function waited(at: Clock, now: number) {
  const minutes = Math.max(0, Math.round((now - seconds(at)) / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

/* ───── reading the model at one moment ───── */

export const latest = <T extends { at: Clock }>(items: readonly T[], now: number) => items.filter(({ at }) => known(at, now)).at(-1);
export const phaseAt = (phases: readonly Phase[], now: number) => latest(phases, now);
export const figureAt = (figure: Figure, now: number) => latest(figure.points, now)?.value;
export const nodeStateAt = (node: SiteNode, now: number) => latest(node.states, now);

export const openActions = (actions: readonly IncidentAction[], now: number) =>
  actions.filter((action): action is IncidentAction & { status: ActionStatus } =>
    action.status !== 'completed' &&
    known(action.at, now) && !(action.closedAt && known(action.closedAt, now)));

export function conflictsAt(conflicts: readonly IncidentConflict[], now: number) {
  const raised = conflicts.filter(({ openedAt, reports }) => openedAt
    ? known(openedAt, now) : reports.every(({ at }) => known(at, now)));
  return {
    open: raised.filter(({ resolvedAt }) => !(resolvedAt && known(resolvedAt, now))),
    settled: raised.filter(({ resolvedAt }) => resolvedAt && known(resolvedAt, now)),
  };
}

export const started = (incident: Incident, now: number) => incident.phases.length > 0 && known(incident.phases[0].at, now);
export const solved = (incident: Incident, now: number) => Boolean(incident.solvedAt && known(incident.solvedAt, now));

/* ───── how things look ───── */

/* Colour comes from the --op-* tokens, and a word goes with it so colour is never the only cue. */
export const stateTone: Record<StateKey, { colour: string; text: string; label: string; badge: 'out' | 'degraded' | 'normal' | 'unknown' | 'outline'; dashed?: boolean }> = {
  out: { colour: 'var(--op-out)', text: 'text-op-out-foreground', label: 'Out', badge: 'out' },
  atRisk: { colour: 'var(--op-degraded)', text: 'text-op-degraded-foreground', label: 'At risk', badge: 'degraded' },
  restored: { colour: 'var(--op-normal)', text: 'text-op-normal-foreground', label: 'Restored', badge: 'normal' },
  planned: { colour: 'var(--op-info)', text: 'text-text-secondary', label: 'Planned', badge: 'outline' },
  underControl: { colour: 'var(--op-unknown)', text: 'text-text-tertiary', label: 'Out, under control', badge: 'unknown', dashed: true },
  normal: { colour: 'var(--op-normal)', text: 'text-text-secondary', label: 'Normal', badge: 'normal' },
  unknown: { colour: 'var(--line-strong)', text: 'text-muted-foreground', label: 'Not recorded', badge: 'unknown' },
};

/** Severity for sorting: what needs attention first. */
export const SEVERITY: Record<StateKey, number> = { out: 0, atRisk: 1, underControl: 2, planned: 3, unknown: 4, restored: 5, normal: 6 };

export const actionStatus: Record<IncidentAction['status'], { label: string; badge: 'degraded' | 'outline' | 'unknown' | 'normal' }> = {
  open: { label: 'Open', badge: 'degraded' },
  'in-progress': { label: 'In progress', badge: 'outline' },
  prepared: { label: 'Prepared', badge: 'unknown' },
  unknown: { label: 'Status not recorded', badge: 'unknown' },
  completed: { label: 'Completed', badge: 'normal' },
};

/** An action still marked open in the workbook: nobody has logged progress on it. */
export const isOpen = ({ status }: IncidentAction) => status === 'open';

/** Teams in a fixed order: the crisis rooms first, then the regions, the field, and partners. */
export function groupByTeam(people: readonly Person[], order: readonly string[]) {
  const groups = new Map<string, Person[]>();
  for (const person of people) groups.set(person.team, [...groups.get(person.team) ?? [], person]);
  const rank = (team: string) => (order.includes(team) ? order.indexOf(team) : order.length);
  return [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}
