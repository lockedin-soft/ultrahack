import { cn } from '@/lib/utils';
import { LOCATION_STATUS } from './crisis-statuses';
import type { SignificantChange } from './types';

export type ChangeStripProps = {
  changes: SignificantChange[];
  /** Shown when nothing changed. */
  emptyText?: string;
  className?: string;
};

/** Significant changes side by side, newest first. A change that brought a state shows its time in that state's colour. */
export function ChangeStrip({ changes, emptyText = 'No significant change yet.', className }: ChangeStripProps) {
  if (!changes.length) return <p className="text-md text-text-tertiary wall:text-display">{emptyText}</p>;
  return (
    <ol className={cn('grid gap-y-3 narrow:grid-flow-col narrow:auto-cols-fr', className)}>
      {changes.map((change, index) => (
        <li key={change.id} className={cn('flex min-w-0 items-baseline gap-4 wall:gap-8', index > 0 && 'narrow:border-l narrow:pl-6 wall:pl-7')}>
          <time className={cn('t text-md font-normal wall:text-display', change.status ? LOCATION_STATUS[change.status].tone : 'text-text-tertiary')}>
            {change.at}
          </time>
          <span className="min-w-0 truncate text-md wall:text-display">{change.title}</span>
        </li>
      ))}
    </ol>
  );
}
