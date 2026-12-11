import { cn } from '@/lib/utils';
import type { StatusDef } from './types';

export type StatusLabelProps = { status: StatusDef; className?: string };

/** A status as an icon and its label, both in the status colour. */
export function StatusLabel({ status, className }: StatusLabelProps) {
  const Icon = status.icon;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', status.tone, className)}>
      <Icon aria-hidden="true" className="size-[1em] shrink-0" />
      <span className="truncate">{status.label}</span>
    </span>
  );
}
