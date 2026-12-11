/**
 * View model of the crisis room (the UI contract).
 * The components render this shape only and never read raw records.
 * A future GET /api/crisis-room should return CrisisRoomBrief as defined here.
 */
import type { LucideIcon } from 'lucide-react';

/** Times are "HH:mm" in the crisis time zone, which `timeZone` names (CET). */
export type ClockTime = string;

export type CrisisMetricId = 'incidents' | 'assets-out' | 'conflicts' | 'actions';

/** Reported state of a location. Colour follows the operational state tokens. */
export type LocationStatus = 'out' | 'restricted' | 'reenergized';

/** Where a response priority stands. */
export type PriorityStatus = 'awaiting-confirmation' | 'in-progress' | 'awaiting-decision';

export interface ReportedLocation {
  id: string;
  name: string;
  status: LocationStatus;
  /** When the status was reported. */
  at: ClockTime;
  /** The number of the location on the schematic, when it is drawn there. */
  marker?: number;
}

/** A node of the grid schematic. Coordinates are percentages of the schematic box (0–100). */
export interface SchematicNode {
  /** Matches ReportedLocation.marker. */
  marker: number;
  x: number;
  y: number;
  /** Where the name sits relative to the marker. */
  labelAt: 'above' | 'below';
}

/** A line of the schematic, as points in percentages of the box. */
export type SchematicLine = { points: [number, number][]; kind: 'feeder' | 'boundary' };

export interface ResponsePriority {
  id: string;
  status: PriorityStatus;
  title: string;
  /** The team that owns it. */
  owner: string;
}

export interface SignificantChange {
  id: string;
  at: ClockTime;
  title: string;
  /** The state the change brought, when it is one. Colours the time. */
  status?: LocationStatus;
}

export interface CrisisRoomBrief {
  /** Product and screen, shown as a breadcrumb. */
  breadcrumb: string[];
  /** Shown when the data is not real, for example "Illustrative data". */
  dataNotice?: string;
  timeZone: string;
  /** The current time on the wall clock. */
  now: ClockTime;
  /** Time of the latest operational report. */
  reportAt: ClockTime;
  eyebrow: string;
  headline: string;
  summary: string;
  metrics: Record<CrisisMetricId, number>;
  locations: ReportedLocation[];
  schematic: { nodes: SchematicNode[]; lines: SchematicLine[] };
  priorities: ResponsePriority[];
  /** Newest first. */
  changes: SignificantChange[];
}

/** One key figure in the metric strip. The list of these is config (crisis-metrics.ts), not JSX. */
export interface CrisisMetricDef {
  id: CrisisMetricId;
  label: string;
  icon: LucideIcon;
  /** Colour of the icon and the figure: neutral, out (brick) or conflict (violet). */
  tone: 'neutral' | 'out' | 'conflict';
}

/** How a status shows: its label, icon and colour. The lists of these are config (crisis-statuses.ts). */
export interface StatusDef {
  label: string;
  icon: LucideIcon;
  /** Text colour class from the status tokens. */
  tone: string;
  /** Border colour class from the status tokens, for markers and outlines. */
  edge: string;
}
