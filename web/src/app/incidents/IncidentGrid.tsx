import { InboxIcon } from 'lucide-react';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { IncidentCard } from './IncidentCard';
import type { IncidentMetricDef, IncidentSummary, IncidentTimeFormat } from './types';

export type IncidentGridProps = {
  incidents: IncidentSummary[];
  metrics: IncidentMetricDef[];
  timeFormat?: IncidentTimeFormat;
  onOpen: (incidentId: string) => void;
  /** Shown when there are no incidents. */
  emptyTitle: string;
  emptyDescription?: string;
  className?: string;
};

/**
 * A responsive grid of incident cards: one column below the narrow breakpoint,
 * then as many columns of at least --spacing(72) as fit. Cards in a row have the same height.
 */
export function IncidentGrid({ incidents, metrics, timeFormat, onOpen, emptyTitle, emptyDescription, className }: IncidentGridProps) {
  if (incidents.length === 0) return <IncidentGridMessage icon={<InboxIcon />} title={emptyTitle} description={emptyDescription} />;
  return (
    <ul role="list" className={cn('grid grid-cols-1 gap-3 narrow:grid-cols-[repeat(auto-fill,minmax(--spacing(72),1fr))]', className)}>
      {incidents.map((incident) => (
        <li key={incident.id} className="min-w-0">
          <IncidentCard incident={incident} metrics={metrics} timeFormat={timeFormat} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

export type IncidentGridMessageProps = {
  icon: React.ReactNode;
  title: string;
  description?: string;
  /** Set for a live state such as loading, so a screen reader announces it. */
  role?: 'status';
};

/** A message in place of the grid: no incidents, or still loading. */
export function IncidentGridMessage({ icon, title, description, role }: IncidentGridMessageProps) {
  return (
    <Empty role={role} className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  );
}
