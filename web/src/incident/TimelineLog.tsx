import { useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Slider } from '@/components/ui/slider';
import { Pressable } from '@/components/ui/pressable';

export type LogEntry = { id: string; time: string; title: string; source: string; detail: string };

export const formatTime = (time: string, timeZone: string, withZone = false) => new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', timeZoneName: withZone ? 'short' : undefined,
}).format(new Date(time));

export function TimelineLog({ entries, start, end, timeZone, labels }: {
  entries: readonly LogEntry[];
  start: string;
  end: string;
  timeZone: string;
  labels: { timeline: string; log: string; filter: string; playhead: string; empty: string };
}) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(entries[0]?.id);
  const timeLabel = (time: string) => formatTime(time, timeZone);
  const needle = query.trim().toLowerCase();
  const matches = entries.filter(({ title, source, detail, time }) =>
    [title, source, detail, timeLabel(time)].some((value) => value.toLowerCase().includes(needle)),
  );
  const selected = matches.find(({ id }) => id === selectedId) ?? matches[0];
  const chronological = [...matches].reverse();
  const startMs = Date.parse(start);
  const duration = Math.max(1, Date.parse(end) - startMs);
  const bucketCount = 28;
  const buckets = Array.from({ length: bucketCount }, () => 0);
  const bucketFor = (time: string) => Math.min(bucketCount - 1, Math.max(0,
    Math.floor((Date.parse(time) - startMs) / duration * bucketCount),
  ));
  for (const entry of matches) buckets[bucketFor(entry.time)] += 1;
  const tallest = Math.max(1, ...buckets);

  return (
    <div className="grid gap-4">
      <section aria-label={labels.timeline} className="grid gap-3 rounded-lg border bg-card p-4">
        <time dateTime={selected?.time ?? start} className="font-heading text-display tabular-nums">
          {selected ? timeLabel(selected.time) : timeLabel(start)}
        </time>
        <div aria-hidden="true" className="flex h-24 items-end gap-0.5 border-b bg-background px-2">
          {buckets.map((count, index) => (
            <span
              key={index}
              className="flex-1 bg-primary/45 data-[selected=true]:bg-primary"
              data-selected={selected && bucketFor(selected.time) === index}
              style={{ height: `${100 * count / tallest}%` }}
            />
          ))}
        </div>
        {selected && chronological.length > 1 && (
          <Slider
            track="thin"
            value={[chronological.indexOf(selected)]}
            max={chronological.length - 1}
            onValueChange={([index]) => setSelectedId(chronological[index]?.id)}
            thumbProps={{ 'aria-label': labels.playhead, 'aria-valuetext': timeLabel(selected.time) }}
          />
        )}
        <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>{timeLabel(start)}</span><span>{timeLabel(end)}</span>
        </div>
      </section>
      <section aria-label={labels.log} className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="font-medium">{labels.log} <span className="ml-1 text-muted-foreground tabular-nums">{matches.length}</span></h2>
          <InputGroup className="w-full narrow:w-64">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput aria-label={labels.filter} placeholder={labels.filter} value={query} onChange={(event) => setQuery(event.target.value)} />
          </InputGroup>
        </div>
        {matches.length ? (
          <ol className="divide-y divide-border">
            {matches.map(({ id, time, title, source, detail }) => (
              <li key={id}>
                <Pressable
                  aria-expanded={selected?.id === id}
                  onClick={() => setSelectedId(id)}
                  className="grid w-full grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-3 px-4 py-3 text-left hover:bg-accent aria-expanded:bg-accent"
                >
                  <time dateTime={time} className="text-muted-foreground tabular-nums">{timeLabel(time)}</time>
                  <FileText aria-hidden="true" className="mt-0.5 size-4 text-primary" />
                  <span className="grid gap-1">
                    <span className="font-medium">{title}</span>
                    <span className="text-xs text-muted-foreground">{source}</span>
                  </span>
                </Pressable>
                {selected?.id === id && <p className="px-4 py-3 text-muted-foreground">{detail}</p>}
              </li>
            ))}
          </ol>
        ) : <p role="status" className="p-4 text-muted-foreground">{labels.empty}</p>}
      </section>
    </div>
  );
}
