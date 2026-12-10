import { CircleHelpIcon, UsersIcon, ZapIcon } from 'lucide-react';
import type { IncidentMetricDef } from './types';

/**
 * The counters on an incident card, in order.
 * Add, remove or reorder a counter here only; the components read this list.
 */
export const INCIDENT_METRICS: IncidentMetricDef[] = [
  { id: 'people', label: 'People involved', icon: UsersIcon, variant: 'count' },
  { id: 'assets', label: 'Assets affected', icon: ZapIcon, variant: 'count' },
  // Violet: a conflict is information quality, not an alarm.
  { id: 'conflicts', label: 'Open conflicts', icon: CircleHelpIcon, variant: 'conflict-count', hideWhenZero: false },
];
