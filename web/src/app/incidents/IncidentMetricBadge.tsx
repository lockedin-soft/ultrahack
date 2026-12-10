import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { IncidentMetricDef } from './types';

export type IncidentMetricBadgeProps = { metric: IncidentMetricDef; value: number };

/** One counter: icon and number. The label is in a tooltip and in the accessible name. */
export function IncidentMetricBadge({ metric, value }: IncidentMetricBadgeProps) {
  const Icon = metric.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant={metric.variant} role="img" aria-label={`${metric.label}: ${value}`}>
          <Icon aria-hidden />
          {value}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{metric.label}</TooltipContent>
    </Tooltip>
  );
}

export type IncidentMetricListProps = {
  metrics: IncidentMetricDef[];
  values: Partial<Record<IncidentMetricDef['id'], number>>;
};

/** The counters of an incident, in the order of the config. A missing value counts as 0. */
export function IncidentMetricList({ metrics, values }: IncidentMetricListProps) {
  const shown = metrics.filter((m) => !(m.hideWhenZero && !values[m.id]));
  return (
    <ul role="list" className="flex min-w-0 flex-wrap items-center gap-1.5">
      {shown.map((metric) => (
        <li key={metric.id}>
          <IncidentMetricBadge metric={metric} value={values[metric.id] ?? 0} />
        </li>
      ))}
    </ul>
  );
}
