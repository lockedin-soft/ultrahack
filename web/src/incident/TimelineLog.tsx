import { CitationPreview } from '@/components/CitationPreview';
import { useReplayScrubber } from '@/timeline/use-replay-scrubber';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ClipboardList, EyeOff, FileText, Mail, Megaphone, MessageSquare, Mic, Newspaper, Phone, Search, StickyNote, X, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Pressable } from '@/components/ui/pressable';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { clockOf, seconds, stateTone, type LogEntry, type Phase, type SourceKind } from './model';
import { timelineStep, timelineTicks, type TimelineTimeFormat } from './timeline-time';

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

/**
 * What was known, minute by minute: every fact as a bar, the status changes labelled, and the log of what was known at `now`.
 * Moving the play head here moves the crisis clock for every screen.
 */
export function TimelineLog({ entries, phases, start, end, now, team, onSeek, onScrubStart, aside, formatTime = clockOf }: {
  entries: readonly LogEntry[];
  phases: readonly Phase[];
  start: number;
  end: number;
  now: number;
  team?: string;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  aside?: ReactNode;
  formatTime?: TimelineTimeFormat;
}) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState<string>();
  const detailPrefix = useId();
  const scrub = useReplayScrubber(now, onSeek, onScrubStart);
  const span = Math.max(0.001, end - start);
  const x = (time: number) => `${100 * (time - start) / span}%`;
  const kinds = FILTERS.find(({ id }) => id === filter)?.kinds ?? [];
  const ordered = useMemo(() => entries
    .filter((entry) => !team || entry.team === team)
    .map((entry) => ({ entry, time: seconds(entry.at) }))
    .filter(({ time }) => Number.isFinite(time)).sort((a, b) => b.time - a.time), [entries, team]);
  const availableKinds = useMemo(() => new Set(entries.map(({ kind }) => kind)), [entries]);
  const filters = FILTERS.filter(({ id, kinds }) => id === 'all' || kinds.some((kind) => availableKinds.has(kind)));
  const needle = query.trim().toLowerCase();
  const knownEntries = ordered.filter(({ time }) => time <= now);
  const log = knownEntries.filter(({ entry }) => (!kinds.length || kinds.includes(entry.kind))
    && (!needle || [entry.title, entry.original, entry.source, entry.sender].some((value) => value?.toLowerCase().includes(needle))));
  const buckets = useMemo(() => {
    const minBucketWidth = span <= 60 ? 1 : span <= 3600 ? 60 : 300;
    const counts = Array.from({ length: Math.min(96, Math.ceil(span / minBucketWidth)) }, () => 0);
    for (const { time } of ordered) {
      if (time < start || time > end) continue;
      const index = Math.min(counts.length - 1, Math.floor((time - start) / span * counts.length));
      counts[index] += 1;
    }
    return counts;
  }, [ordered, start, end, span]);
  const tallest = Math.max(1, ...buckets);
  const showsDate = formatTime(start).length > 5;
  const showsSeconds = ordered.some(({ time }) => time % 60 !== 0);
  const eventColumns = showsDate
    ? showsSeconds ? 'narrow:grid-cols-[--spacing(39)_--spacing(7)_minmax(0,1fr)_auto]' : 'narrow:grid-cols-[--spacing(27)_--spacing(7)_minmax(0,1fr)_auto]'
    : showsSeconds ? 'narrow:grid-cols-[--spacing(24)_--spacing(7)_minmax(0,1fr)_auto]' : 'narrow:grid-cols-[--spacing(13)_--spacing(7)_minmax(0,1fr)_auto]';
  const ticks = timelineTicks(start, end);
  const step = timelineStep(span);
  const phaseTimes = phases.map((phase) => ({ phase, time: seconds(phase.at) }))
    .filter(({ time }) => time >= start && time <= end);

  return (
    <div className="grid gap-4">
      <section aria-label="Timeline" className="tile rounded-lg p-4 narrow:p-5">
        <p className="text-ui text-text-secondary"><span className="t">{knownEntries.length}</span> {knownEntries.length === 1 ? 'event' : 'events'} at this point</p>
        <div className="relative mt-3 flex h-16 items-end gap-px border-b border-line-strong">
          {phaseTimes.map(({ phase, time }, index) => (
            <span key={phase.at + index} aria-hidden="true" className="absolute top-0 bottom-0 border-l border-line-strong/60" style={{ left: x(time) }} />
          ))}
          {buckets.map((count, index) => (
            <span key={index} aria-hidden="true" className={cn('relative flex-1 rounded-t-xs', start + index * span / buckets.length <= now ? 'bg-primary/80' : 'bg-secondary')}
              style={{ height: `${count ? Math.max(6, 100 * count / tallest) : 0}%` }} />
          ))}
          <span aria-hidden="true" className="absolute -top-2 bottom-0 border-l-2 border-foreground" style={{ left: x(scrub.time) }} />
        </div>
        {ticks.length > 1 && <div aria-hidden="true" className="relative mt-1.5 h-5 text-ui text-muted-foreground">
          {ticks.map((t, i) => <span key={t}
            className={cn('t absolute whitespace-nowrap', i === ticks.length - 1 ? '-translate-x-full' : i > 0 && '-translate-x-1/2', i % 2 !== 0 && i < ticks.length - 1 && 'max-narrow:hidden')}
            style={{ left: x(t) }}>{formatTime(t, span <= 60)}</span>)}
        </div>}
        <Slider className="mt-3" track="thin" value={[scrub.time]} min={start} max={end} step={step} disabled={start >= end} {...scrub.handlers} thumbProps={{ 'aria-label': 'Timeline time', 'aria-valuetext': formatTime(scrub.time, true) }} />
        {!aside && phaseTimes.length > 0 && (
          <Collapsible className="group/changes mt-3 border-t pt-1.5">
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm">Status changes <ChevronDown className="transition-transform group-data-[state=open]/changes:rotate-180" /></Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ol className="divide-y">
                {phaseTimes.map(({ phase, time }, index) => (
                  <li key={phase.at + index}>
                    <Pressable onClick={() => onSeek(time)}
                      className="flex w-full items-baseline gap-2 rounded-sm px-2 py-2 text-ui hover:bg-accent">
                      <time className="t shrink-0 text-muted-foreground">{formatTime(time, time % 60 !== 0)}</time>
                      <span className={time <= now ? 'text-foreground' : 'text-muted-foreground'}>{phase.text}</span>
                      <Badge variant={stateTone[phase.state].badge} shape="square" className="ml-auto max-narrow:hidden">{stateTone[phase.state].label}</Badge>
                    </Pressable>
                  </li>
                ))}
              </ol>
            </CollapsibleContent>
          </Collapsible>
        )}
      </section>

      <div className={cn('grid items-start gap-4', aside && 'compact:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]')}>
        {aside}
        <section aria-label="Log" className="tile min-w-0 overflow-hidden rounded-lg">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-strip px-4 py-3">
            {filters.length > 2 && <ToggleGroup type="single" size="sm" variant="selection" value={filter} aria-label="Filter by source"
              onValueChange={(value) => setFilter(value || 'all')} className="flex-wrap">
              {filters.map(({ id, label }) => <ToggleGroupItem key={id} value={id} className="text-ui">{label}</ToggleGroupItem>)}
            </ToggleGroup>}
            <InputGroup className="w-full narrow:w-56">
              <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
              <InputGroupInput ref={searchRef} aria-label="Filter the log" placeholder="Filter the log…" value={query} onChange={(event) => setQuery(event.target.value)} />
              {query && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton size="icon-xs" aria-label="Clear log search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X /></InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
          </div>
          {log.length ? (
            <ol className="divide-y divide-border">
              {log.map(({ entry, time }) => {
                const Icon = SOURCE_ICON[entry.kind];
                const open = entry.id === openId;
                const detailId = `${detailPrefix}-${entry.id}`;
                return (
                  <li key={entry.id}>
                    <Pressable aria-expanded={open} aria-controls={open ? detailId : undefined}
                      onClick={() => setOpenId(open ? undefined : entry.id)}
                      className={cn('grid w-full grid-cols-[minmax(--spacing(13),max-content)_--spacing(7)_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5 text-left hover:bg-accent aria-expanded:bg-accent', eventColumns)}>
                      <time className="t pt-1 text-sm text-text-secondary narrow:whitespace-nowrap">{formatTime(time, time % 60 !== 0)}</time>
                      <span className="flex size-7 items-center justify-center rounded-sm border bg-card text-text-tertiary"><Icon aria-hidden="true" className="size-3.5" /></span>
                      <span className="grid min-w-0 gap-0.5">
                        <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground', !open && 'line-clamp-2')}>
                          {entry.title}
                        </span>
                        {(entry.disputed || entry.hidden) && (
                          <span className="flex flex-wrap items-center gap-1.5">
                            {entry.disputed && <Badge variant="conflict" shape="square" className="text-ui">Disputed</Badge>}
                            {entry.hidden && <Badge variant="unknown" shape="square" className="text-ui"><EyeOff />Hidden row</Badge>}
                          </span>
                        )}
                      </span>
                      <ChevronDown aria-hidden="true" className={cn('mt-1 size-4 text-text-secondary', open && 'rotate-180')} />
                    </Pressable>
                    {open && (
                      <div id={detailId} className="grid justify-items-start gap-2 bg-accent px-4 pb-3 text-ui wrap-anywhere text-text-secondary">
                        {entry.original && <p className="italic">“{entry.original}”</p>}
                        {(entry.sender || entry.source || entry.lang) && (
                          <p>{[entry.sender, entry.source, entry.lang?.toUpperCase()].filter(Boolean).join(' · ')}</p>
                        )}
                        {entry.citation && <CitationPreview citation={entry.citation} />}
                        {time >= start && time <= end && (
                          <Button variant="outline" size="sm" onClick={() => onSeek(time)}>Jump to event</Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : <p role="status" className="p-4 text-muted-foreground">{query || filter !== 'all' ? 'No facts match the filter.' : team ? 'No reports from this team at this replay time.' : 'Nothing was known yet at this time.'}</p>}
        </section>
      </div>
    </div>
  );
}
