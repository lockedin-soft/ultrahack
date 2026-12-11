import { cn } from '@/lib/utils';
import { LOCATION_STATUS } from './crisis-statuses';
import type { SignificantChange } from './types';

export type ChangeStripProps = {
  changes: SignificantChange[];
  className?: string;
};

/** Significant changes side by side, newest first. A change that brought a state shows its time in that state's colour. */
export function ChangeStrip({ changes, className }: ChangeStripProps) {
  return (
    <ol className={cn('grid gap-y-3 narrow:grid-flow-col narrow:auto-cols-fr', className)}>
      {changes.map((change, index) => (
        <li key={change.id} className={cn('flex min-w-0 items-baseline gap-4 full:gap-8', index > 0 && 'narrow:border-l narrow:pl-6 full:pl-7')}>
          <time className={cn('t text-md font-normal full:text-display', change.status ? LOCATION_STATUS[change.status].tone : 'text-text-tertiary')}>
            {change.at}
          </time>
          <span className="min-w-0 truncate text-md full:text-display">{change.title}</span>
        </li>
      ))}
    </ol>
  );
}
