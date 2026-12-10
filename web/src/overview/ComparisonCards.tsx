import { Badge } from '@/components/ui/badge';
import './overview-layout.css';

export type ComparisonEntry = { time: string; source: string; quote: string; status: string };

export function ComparisonCards({ entries }: { entries: readonly ComparisonEntry[] }) {
  return (
    <ul className="comparison-cards grid gap-1.5">
      {entries.map(({ time, source, quote, status }) => (
        <li key={source + time} className="flex min-w-0 flex-col gap-1 border bg-card px-2 py-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <time className="text-xs tabular-nums text-muted-foreground">{time}</time>
            <Badge variant="outline" shape="square" size="sm">{status}</Badge>
          </div>
          <blockquote className="text-ui font-semibold">“{quote}”</blockquote>
          <p className="text-xs text-muted-foreground">{source}</p>
        </li>
      ))}
    </ul>
  );
}
