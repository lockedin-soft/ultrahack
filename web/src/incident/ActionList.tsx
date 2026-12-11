import { useState } from 'react';
import { Clock3, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { actionStatus, seconds, waited, type ActionStatus, type IncidentAction } from './model';

const ORDER: ActionStatus[] = ['open', 'in-progress', 'prepared', 'unknown'];
const BAR: Record<ActionStatus, string> = {
  open: 'bg-op-degraded',
  'in-progress': 'bg-primary',
  prepared: 'bg-op-unknown',
  unknown: 'bg-op-unknown',
};

/** Open actions at `now`, the ones nobody has logged progress on first, with a filter by status. Each action shows its owner and how long it has waited. */
export function ActionList({ actions, now, filters = true, showIncident, emptyMessage = 'No open actions.' }: {
  actions: readonly (IncidentAction & { status: ActionStatus; incident?: string })[];
  now: number;
  filters?: boolean;
  showIncident?: boolean;
  emptyMessage?: string;
}) {
  const [filter, setFilter] = useState<ActionStatus | 'all'>('all');
  const sorted = [...actions].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || seconds(a.at) - seconds(b.at));
  const present = ORDER.filter((status) => actions.some((action) => action.status === status));
  const activeFilter = filters && present.length > 1 && filter !== 'all' && present.includes(filter) ? filter : 'all';
  const shown = activeFilter === 'all' ? sorted : sorted.filter(({ status }) => status === activeFilter);

  if (!actions.length) return <p className="p-1 text-muted-foreground" role="status">{emptyMessage}</p>;
  return (
    <div className="grid gap-3">
      {filters && present.length > 1 && (
        <ToggleGroup type="single" size="sm" variant="selection" value={activeFilter} aria-label="Filter actions by status"
          onValueChange={(value) => setFilter((value || 'all') as ActionStatus | 'all')} className="flex-wrap">
          <ToggleGroupItem value="all">All <span className="t text-muted-foreground">{actions.length}</span></ToggleGroupItem>
          {present.map((status) => (
            <ToggleGroupItem key={status} value={status}>
              {actionStatus[status].label} <span className="t text-muted-foreground">{actions.filter((action) => action.status === status).length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <ul className="grid gap-2">
        {shown.map((action) => {
          const look = actionStatus[action.status];
          return (
            <li key={action.id} className="relative overflow-hidden rounded-md border bg-card py-2.5 pr-3 pl-4">
              <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', BAR[action.status])} />
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold wrap-anywhere text-foreground">
                  {action.title}
                </p>
                <Badge variant={look.badge} shape="square" className="shrink-0 text-ui">{look.label}</Badge>
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-muted-foreground">
                {showIncident && action.incident && <span className="text-text-secondary">{action.incident}</span>}
                <span className="flex items-center gap-1"><UserRound aria-hidden="true" className="size-3" />{action.owner}</span>
                <span className="flex items-center gap-1"><Clock3 aria-hidden="true" className="size-3" />
                  <span>since <span className="t text-text-secondary">{action.at}</span> · {waited(action.at, now)}</span>
                </span>
                {action.due && <span>Expected <span className="text-text-secondary">{action.due}</span></span>}
              </p>
              {action.detail && <p className="mt-1.5 text-ui text-text-secondary">{action.detail}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
