import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatIncidentTime } from './format';
import { IncidentMetricList } from './IncidentMetricBadge';
import type { IncidentLevel, IncidentMetricDef, IncidentSummary, IncidentTimeFormat } from './types';

/** The incident level as the DS level badge: L1 to L3. */
export function IncidentLevelBadge({ level }: { level: IncidentLevel }) {
  return <Badge variant="outline" shape="square" size="md" weight="strong">L{level}</Badge>;
}

/** A time readout in the incident time zone. */
export function IncidentTime({ iso, format, className }: { iso: string; format?: IncidentTimeFormat; className?: string }) {
  return (
    <time dateTime={iso} className={cn('t text-ui whitespace-nowrap text-text-secondary', className)}>
      {formatIncidentTime(iso, format)}
    </time>
  );
}

export type IncidentCardProps = {
  incident: IncidentSummary;
  /** The counters to show, in order. */
  metrics: IncidentMetricDef[];
  /** How to show the start time. Default 'time'. */
  timeFormat?: IncidentTimeFormat;
  onOpen: (incidentId: string) => void;
  className?: string;
};

/**
 * One incident in a grid: level and start time, title, location, summary, counters and View.
 * Presentational: everything comes through props. View is the only action; the card itself is not clickable.
 */
export function IncidentCard({ incident, metrics, timeFormat, onOpen, className }: IncidentCardProps) {
  const { id, level, title, location, summary, startedAt } = incident;
  return (
    <Card size="sm" className={cn('h-full min-w-0', className)}>
      <CardHeader className="flex items-center justify-between gap-2">
        <IncidentLevelBadge level={level} />
        <IncidentTime iso={startedAt} format={timeFormat} />
      </CardHeader>
      <CardContent className="flex min-w-0 flex-1 flex-col gap-1">
        <CardTitle role="heading" aria-level={3} className="truncate" title={title}>{title}</CardTitle>
        <CardDescription className="truncate" title={location}>{location}</CardDescription>
        <p className="mt-1 line-clamp-2 text-ui text-text-secondary">{summary}</p>
      </CardContent>
      <CardFooter className="justify-between gap-2">
        <IncidentMetricList metrics={metrics} values={incident.metrics} />
        <Button size="sm" aria-label={`View ${title}`} onClick={() => onOpen(id)}>View</Button>
      </CardFooter>
    </Card>
  );
}
