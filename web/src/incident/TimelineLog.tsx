import { useState } from 'react';
import { ClipboardList, EyeOff, FileText, Mail, Megaphone, MessageSquare, Mic, Newspaper, Phone, Search, StickyNote, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CitationPreview } from '@/components/CitationPreview';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Pressable } from '@/components/ui/pressable';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useReplayScrubber } from '@/timeline/use-replay-scrubber';
import { clockOf, known, seconds, stateTone, type LogEntry, type Phase, type SourceKind } from './model';

export const SOURCE_ICON: Record<SourceKind, LucideIcon> = {
  log: FileText, action: ClipboardList, chat: MessageSquare, call: Phone, email: Mail, transcript: Mic, note: StickyNote, social: Megaphone, press: Newspaper,
};
const FILTERS: { id: string; label: string; kinds: SourceKind[] }[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: 'log', label: 'Logging', kinds: ['log', 'action', 'note'] },
  { id: 'chat', label: 'Chats', kinds: ['chat'] },
  { id: 'call', label: 'Calls and mail', kinds: ['call', 'email', 'transcript'] },
  { id: 'public', label: 'Press and social', kinds: ['press', 'social'] },
];
const BUCKET = 5 * 60;
const LABEL_ROWS = 3;

/**
 * What was known, minute by minute: every fact as a bar, the status changes labelled, and the log of what was known at `now`.
 * Moving the play head here moves the crisis clock for every screen.
 */
export function TimelineLog({ entries, phases, start, end, now, onSeek, onScrubStart }: {
  entries: readonly LogEntry[];
  phases: readonly Phase[];
  start: number;
  end: number;
  now: number;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
}) {
  const scrub = useReplayScrubber(now, onSeek, onScrubStart);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState<string>();
  const span = Math.max(1, end - start);
  const x = (time: number) => `${100 * (time - start) / span}%`;
  const kinds = FILTERS.find(({ id }) => id === filter)?.kinds ?? [];
  const needle = query.trim().toLowerCase();
  const knownEntries = entries.filter(({ at }) => known(at, now));
  const log = [...knownEntries].reverse().filter((entry) => (!kinds.length || kinds.includes(entry.kind))
    && (!needle || [entry.title, entry.original ?? '', entry.source, entry.sender ?? ''].some((v) => v.toLowerCase().includes(needle))));

  const buckets = Array.from({ length: Math.ceil(span / BUCKET) }, () => 0);
  for (const { at } of entries) {
    const index = Math.floor((seconds(at) - start) / BUCKET);
    if (index >= 0 && index < buckets.length) buckets[index] += 1;
  }
  const tallest = Math.max(1, ...buckets);
  const hours = Array.from({ length: Math.floor(span / 3600) + 2 }, (_, i) => Math.ceil(start / 3600) * 3600 + i * 3600).filter((t) => t <= end);

  return (
    <div className="grid gap-5">
      <section aria-label="Timeline" className="tile rounded-lg p-4 narrow:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-heading text-lg">Timeline</h2>
          <p className="text-xs text-muted-foreground"><span className="t text-text-secondary">{knownEntries.length}</span> of {entries.length} facts known at <span className="t text-text-secondary">{clockOf(now)}</span></p>
        </div>
        <div aria-hidden="true" className="relative mt-4 h-16">
          {phases.map((phase, index) => {
            const t = seconds(phase.at);
            return (
              <span key={phase.at + index} className={cn('absolute flex max-w-[26%] items-baseline gap-1.5 truncate text-2xs', (t - start) / span > 0.74 && '-translate-x-full')}
                style={{ left: x(t), top: `calc(var(--spacing) * ${5 * (index % LABEL_ROWS)})` }}>
                <span aria-hidden="true" className="size-1.5 shrink-0 self-center rounded-full" style={{ background: stateTone[phase.state].colour }} />
                <span className="t text-foreground">{phase.at}</span>
                <span className={cn('truncate', t <= now ? 'text-text-secondary' : 'text-text-faint')}>{phase.text}</span>
              </span>
            );
          })}
        </div>
        <div className="relative flex h-24 items-end gap-px border-b border-line-strong">
          {phases.map((phase, index) => (
            <span key={`tick-${index}`} aria-hidden="true" className="absolute top-0 bottom-0 border-l border-line-strong/60" style={{ left: x(seconds(phase.at)) }} />
          ))}
          {buckets.map((count, index) => (
            <span key={index} aria-hidden="true" className={cn('relative flex-1 rounded-t-xs', start + index * BUCKET <= now ? 'bg-primary/80' : 'bg-secondary')}
              style={{ height: `${count ? Math.max(6, 100 * count / tallest) : 0}%` }} />
          ))}
          <span aria-hidden="true" className="absolute -top-2 bottom-0 border-l-2 border-foreground" style={{ left: x(scrub.time) }} />
        </div>
        <div aria-hidden="true" className="relative mt-1.5 h-4 text-2xs text-muted-foreground">
          {hours.map((t) => <span key={t} className="t absolute -translate-x-1/2" style={{ left: x(t) }}>{clockOf(t)}</span>)}
        </div>
        <Slider className="mt-3" track="thin" value={[scrub.time]} min={start} max={end} step={60}
          {...scrub.handlers} thumbProps={{ 'aria-label': 'Crisis time', 'aria-valuetext': clockOf(scrub.time) }} />
      </section>

      <section aria-label="Log" className="tile overflow-hidden rounded-lg">
        <div className="flex flex-wrap items-center gap-3 border-b bg-strip px-4 py-3">
          <h2 className="font-heading text-lg">Log</h2>
          <p className="text-xs text-muted-foreground">Newest first. Select a fact to read it in full and move the clock to it.</p>
          <div className="flex w-full flex-wrap items-center gap-2 narrow:ml-auto narrow:w-auto">
            <ToggleGroup type="single" size="xs" variant="selection" value={filter} aria-label="Filter by source"
              onValueChange={(value) => setFilter(value || 'all')} className="flex-wrap">
              {FILTERS.map(({ id, label }) => <ToggleGroupItem key={id} value={id}>{label}</ToggleGroupItem>)}
            </ToggleGroup>
            <InputGroup className="w-full narrow:w-56">
              <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
              <InputGroupInput aria-label="Filter the log" placeholder="Filter the log…" value={query} onChange={(event) => setQuery(event.target.value)} />
            </InputGroup>
          </div>
        </div>
        {log.length ? (
          <ol className="divide-y divide-border">
            {log.map((entry) => {
              const Icon = SOURCE_ICON[entry.kind];
              const open = entry.id === openId;
              return (
                <li key={entry.id}>
                  <Pressable aria-expanded={open}
                    onClick={() => { setOpenId(open ? undefined : entry.id); onSeek(seconds(entry.at)); }}
                    className="grid w-full grid-cols-[--spacing(11)_--spacing(7)_minmax(0,1fr)] items-start gap-3 px-4 py-2.5 text-left hover:bg-accent aria-expanded:bg-accent mid:grid-cols-[--spacing(11)_--spacing(7)_minmax(0,1fr)_--spacing(64)]">
                    <time className="t pt-1 text-ui text-muted-foreground">{entry.at}</time>
                    <span className="flex size-7 items-center justify-center rounded-sm border bg-card text-text-tertiary"><Icon aria-hidden="true" className="size-3.5" /></span>
                    <span className="grid min-w-0 gap-0.5">
                      <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-ui text-foreground', !open && 'line-clamp-2')}>
                        {entry.title}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {entry.lang && <Badge variant="outline" shape="square" size="tag" className="uppercase">{entry.lang}</Badge>}
                        {entry.disputed && <Badge variant="conflict" shape="square" size="tag">Disputed</Badge>}
                        {entry.hidden && <Badge variant="unknown" shape="square" size="tag"><EyeOff />Hidden row</Badge>}
                        <span className="truncate text-2xs text-muted-foreground mid:hidden">{entry.sender ? `${entry.sender} · ` : ''}{entry.source}</span>
                      </span>
                      {open && entry.original && <span className="mt-1 text-xs text-text-tertiary italic">“{entry.original}”</span>}
                    </span>
                    <span className="hidden min-w-0 pt-1 text-right text-2xs text-muted-foreground mid:grid">
                      {entry.sender && <span className="truncate text-text-secondary">{entry.sender}</span>}
                      <span className="truncate">{entry.source}</span>
                    </span>
                  </Pressable>
                  {open && entry.citation && (
                    <div className="bg-accent pb-3 ps-28 pe-4">
                      <CitationPreview citation={entry.citation} />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : <p role="status" className="p-4 text-muted-foreground">{query || filter !== 'all' ? 'No facts match the filter.' : 'Nothing was known yet at this time.'}</p>}
      </section>
    </div>
  );
}
