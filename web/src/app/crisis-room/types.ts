import type { LucideIcon } from 'lucide-react';

export type CrisisMetricId = 'incidents' | 'assets-out' | 'conflicts' | 'actions';

export interface CrisisMetricDef {
  id: CrisisMetricId;
  label: string;
  icon: LucideIcon;
  tone: 'neutral' | 'out' | 'conflict';
}

export type ReportStatus = 'loading' | 'unavailable' | 'ready';
