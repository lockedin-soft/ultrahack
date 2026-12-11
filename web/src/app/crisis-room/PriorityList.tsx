import { cn } from '@/lib/utils';
import { PRIORITY_STATUS } from './crisis-statuses';
import { StatusLabel } from './StatusLabel';
import type { ResponsePriority } from './types';

export type PriorityListProps = {
  priorities: ResponsePriority[];
  /** How each status shows. Default PRIORITY_STATUS. A status with `highlight` gets an outline in its colour. */
  statuses?: typeof PRIORITY_STATUS;
  /** Shown when there is no open priority. */
  emptyText?: string;
  className?: string;
};

/** What the room must do next, in order: status, the task and the team that owns it. */
export function PriorityList({ priorities, statuses = PRIORITY_STATUS, emptyText = 'No open priority.', className }: PriorityListProps) {
  if (!priorities.length) return <p className="py-2 text-sm text-text-tertiary wall:text-title">{emptyText}</p>;
  return (
    <ol className={cn('grid content-start', className)}>
      {priorities.map((priority) => {
        const status = statuses[priority.status];
        return (
          <li key={priority.id}
            className={cn('grid gap-0.5 border-b px-5 py-3 last:border-b-0 wall:py-4',
              status.highlight && cn('rounded-sm border bg-op-degraded/5 last:border-b', status.edge))}>
            <StatusLabel status={status} className="text-2xs tracking-wide uppercase wall:text-lg" />
            <p className="text-md font-medium wall:text-display">{priority.title}</p>
            <p className="text-ui text-text-tertiary wall:text-title">{priority.owner}</p>
          </li>
        );
      })}
    </ol>
  );
}
