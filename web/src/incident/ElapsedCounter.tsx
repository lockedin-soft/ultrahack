import { cn } from '@/lib/utils';
import { formatElapsed } from './model';

/** A duration in seconds as hh:mm:ss. It ticks when the crisis clock runs. */
export function ElapsedCounter({ seconds, className }: { seconds: number; className?: string }) {
  const text = formatElapsed(seconds);
  return (
    <time dateTime={`PT${Math.max(0, Math.floor(seconds))}S`} className={cn('t tabular-nums', className)}>{text}</time>
  );
}
