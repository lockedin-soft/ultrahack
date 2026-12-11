import { cn } from '@/lib/utils';
import type { LogEntry } from '@/incident/model';

export function ChangeStrip({ changes }: { changes: readonly LogEntry[] }) {
  if (!changes.length) return <p className="text-sm text-text-secondary">No updates at this replay time.</p>;
  return (
    <ol className="grid gap-3 narrow:grid-flow-col narrow:auto-cols-fr">
      {changes.map(({ id, at, title }, index) => (
        <li key={id} className={cn('flex min-w-0 items-baseline gap-3', index > 0 && 'narrow:border-l narrow:pl-4')}>
          <time className="t text-md text-text-secondary wall:text-title">{at}</time>
          <span className="min-w-0 text-sm wrap-anywhere wall:text-lg">{title}</span>
        </li>
      ))}
    </ol>
  );
}
