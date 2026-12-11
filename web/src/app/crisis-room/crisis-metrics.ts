import { GitFork, ListChecks, Network, Siren } from 'lucide-react';
import type { CrisisMetricDef } from './types';

/**
 * The key figures under the brief, in order.
 * Add, remove or reorder a figure here only; the components read this list.
 */
export const CRISIS_METRICS: CrisisMetricDef[] = [
  { id: 'incidents', label: 'Open incidents', icon: Siren, tone: 'neutral' },
  { id: 'assets-out', label: 'Assets reported out', icon: Network, tone: 'out' },
  // Violet: a conflict is information quality, not an alarm.
  { id: 'conflicts', label: 'Open conflicts', icon: GitFork, tone: 'conflict' },
  { id: 'actions', label: 'Open actions', icon: ListChecks, tone: 'neutral' },
];
