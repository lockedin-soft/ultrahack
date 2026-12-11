import { cn } from '@/lib/utils';
import { PRIORITY_STATUS } from './crisis-statuses';
import { StatusLabel } from './StatusLabel';
import type { ResponsePriority } from './types';

export type PriorityListProps = {
  priorities: ResponsePriority[];
  /** How each status shows. Default PRIORITY_STATUS. A status with `highlight` gets an outline in its colour. */
  statuses?: typeof PRIORITY_STATUS;
  className?: string;
};

/** What the room must do next, in order: status, the task and the team that owns it. */
export function PriorityList({ priorities, statuses = PRIORITY_STATUS, className }: PriorityListProps) {
  return (
    <ol className={cn('grid content-start', className)}>
      {priorities.map((priority) => {
        const status = statuses[priority.status];
        return (
          <li key={priority.id}
            className={cn('grid gap-0.5 border-b px-5 py-3 last:border-b-0 full:py-4',
              status.highlight && cn('rounded-sm border bg-op-degraded/5 last:border-b', status.edge))}>
            <StatusLabel status={status} className="text-2xs tracking-wide uppercase full:text-lg" />
            <p className="text-md font-medium full:text-display">{priority.title}</p>
            <p className="text-ui text-text-tertiary full:text-title">{priority.owner}</p>
          </li>
        );
      })}
    </ol>
  );
}
