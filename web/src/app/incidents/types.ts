/**
 * View model of the incident dashboard (the UI contract).
 * The card renders this shape only and never reads raw records.
 * The future GET /api/incidents should return IncidentSummary[] as defined here.
 */
import type { LucideIcon } from 'lucide-react';

/** Shown as L1 to L3. L3 is the most severe. */
export type IncidentLevel = 1 | 2 | 3;

export type IncidentStatus = 'ongoing' | 'resolved';

export type IncidentMetricId = 'people' | 'assets' | 'conflicts';

export interface IncidentSummary {
  id: string;
  /** SYN-2027-S1 … SYN-2027-S3 */
  scenarioId: string;
  level: IncidentLevel;
  status: IncidentStatus;
  title: string;
  /** Station, circuit or site, human-readable. */
  location: string;
  /** One or two sentences. */
  summary: string;
  /** ISO 8601 with offset. */
  startedAt: string;
  resolvedAt?: string;
  /** station:<geo_node_id> / circuit:<branch_uid>, when known. */
  assetIds: string[];
  /** Crisis cells involved (CCNO, CC-Sud, …). */
  cells: string[];
  metrics: Record<IncidentMetricId, number>;
  /** True for every fixture entry. */
  isMock?: boolean;
}

/** One counter on the card. The list of these is config (incident-metrics.ts), not JSX. */
export interface IncidentMetricDef {
  id: IncidentMetricId;
  /** Shown in the tooltip and read in the accessible label. */
  label: string;
  icon: LucideIcon;
  /** Badge variant: count for a plain number, conflict-count (violet) for open conflicts. */
  variant: 'count' | 'conflict-count';
  /** Hide the counter when its value is 0. Default false. */
  hideWhenZero?: boolean;
}

/** How a card shows its start time: the time only, or the date and the time. */
export type IncidentTimeFormat = 'time' | 'date-time';

/** One tab of the dashboard. The list of these is config (incident-views.ts). */
export interface IncidentViewDef {
  id: string;
  label: string;
  filter: (incident: IncidentSummary) => boolean;
  sort: (a: IncidentSummary, b: IncidentSummary) => number;
  /** Default 'time'. */
  timeFormat?: IncidentTimeFormat;
  /** Shown when the tab has no incidents. */
  emptyTitle: string;
  emptyDescription?: string;
}
