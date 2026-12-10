import { cn } from '@/lib/utils';

/** Words ("prepared", "shutting down") and long values always use the display size; short figures grow when their tile is wide enough. */
const isLong = (value: string) => value.length > 9 || /\p{L}{4,}/u.test(value);

/** A key figure on the wall: the label, a large value, and a short note under it. Use it inside a <dl>. */
export function WallStat({ label, value, note, tone = 'text-foreground', className }: {
  label: string;
  value: string;
  note?: string;
  /** A text colour class. Keep colour for abnormal values. */
  tone?: string;
  className?: string;
}) {
  return (
    <div className={cn('tile @container grid min-w-0 content-start gap-1 rounded-lg px-4 py-3', className)}>
      <dt className="truncate text-sm text-muted-foreground">{label}</dt>
      <dd className={cn('t truncate leading-tight', isLong(value) ? 'text-title @stat:text-display' : 'text-display @stat:text-counter', tone)} title={value}>{value}</dd>
      {note && <dd className="truncate text-sm text-text-tertiary">{note}</dd>}
    </div>
  );
}
