import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Info, Pause, Play, SkipBack } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import './timeline-view.css';

export type TimelineEvent = {
  id: string;
  time: number;
  text: string;
  source: string;
  original?: string;
  reporter?: string;
  language?: string;
  disputed?: boolean;
  icon?: ReactNode;
};

type TimelineMilestone = {
  time: number;
  label: string;
  detail: string;
};

type TimelineViewProps = {
  events: readonly TimelineEvent[];
  milestones: readonly TimelineMilestone[];
  start: number;
  end: number;
  time: number;
  tickInterval: number;
  playing: boolean;
  speed: number;
  speeds: readonly number[];
  formatTime: (time: number) => string;
  onSeek: (time: number) => void;
  onTogglePlayback: () => void;
  onRestart: () => void;
  onSpeedChange: (speed: number) => void;
  labels: {
    title: string; region: string; play: string; pause: string; restart: string;
    seek: string; speed: string; speedUnit: string; end: string; complete: string;
    helpTitle: string; help: string; log: string; empty: string;
    speedOption: (speed: number) => string;
    status: (time: string) => string;
    count: (count: number) => string;
    jump: (time: string, text: string) => string;
  };
};

export function TimelineView({
  events, milestones, start, end, time, tickInterval, playing, speed, speeds, formatTime,
  onSeek, onTogglePlayback, onRestart, onSpeedChange, labels,
}: TimelineViewProps) {
  const titleId = useId();
  const logId = useId();
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selection, setSelection] = useState<string>();
  const [selectedMilestone, setSelectedMilestone] = useState<TimelineMilestone>();
  const compact = width < 550;
  const span = Math.max(1, end - start);
  const position = (value: number) => `${100 * (value - start) / span}%`;
  const timeLabel = formatTime(time);
  const inRange = useMemo(() => events.filter((event) => event.time >= start && event.time <= end)
    .sort((a, b) => a.time - b.time), [events, start, end]);
  const log = inRange.filter((event) => event.time <= time).reverse();
  const bars = useMemo(() => {
    const bucket = span / 80;
    const density = Array.from({ length: 80 }, (_, index) => {
      const from = start + index * bucket;
      return inRange.reduce((sum, event) => {
        if (event.time > from + bucket || event.time < from - bucket * 6) return sum;
        return sum + Math.exp(-Math.max(0, from - event.time) / (span / 25));
      }, 0);
    });
    const peak = Math.max(1, ...density);
    return density.map((value) => 100 * value / peak);
  }, [inRange, span, start]);

  useEffect(() => {
    if (!track.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  const markers = useMemo(() => {
    if (!width) return [];
    let previousEnd = -Infinity;
    return [...milestones].sort((a, b) => a.time - b.time).flatMap((milestone) => {
      if (milestone.time < start || milestone.time > end) return [];
      const x = (milestone.time - start) / span * width;
      const labelWidth = compact ? 48 : milestone.label.length * 7 + 52;
      const left = Math.max(0, Math.min(x - labelWidth / 2, width - labelWidth));
      if (left < previousEnd + 12) return [];
      previousEnd = left + labelWidth;
      return [{ milestone, left, labelWidth }];
    });
  }, [compact, end, milestones, span, start, width]);

  const tickStride = tickInterval * (compact ? 2 : 1);
  const ticks: number[] = [];
  if (tickStride > 0) {
    for (let tick = Math.ceil(start / tickStride) * tickStride; tick <= end; tick += tickStride) ticks.push(tick);
  }

  function seek(value: number, id?: string) {
    setSelection(id);
    setSelectedMilestone(undefined);
    onSeek(value);
  }

  return (
    <section aria-labelledby={titleId}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h1 id={titleId} className="text-xl">{labels.title}</h1>
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-line-strong bg-secondary px-2 py-1 text-ui text-text-secondary">
          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
          <span>{time >= end ? labels.complete : labels.status(timeLabel)}</span>
          {time < end && <Button variant="outline" size="xs" onClick={() => seek(end)}>{labels.end}</Button>}
        </div>
      </header>

      <div className="mx-auto grid max-w-[calc(var(--breakpoint-full)+var(--spacing)*8)] gap-7 px-4 py-5 narrow:px-5 narrow:py-6">
        <section aria-label={labels.region} className="grid gap-3.5 rounded-md border bg-strip px-5 pt-5 pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="icon" aria-label={playing ? labels.pause : labels.play} disabled={start >= end}
              onClick={() => { setSelection(undefined); setSelectedMilestone(undefined); onTogglePlayback(); }}>
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
            <Button variant="outline" size="icon" aria-label={labels.restart} disabled={start >= end}
              onClick={() => { setSelection(undefined); setSelectedMilestone(undefined); onRestart(); }}><SkipBack /></Button>
            <time className="t ml-2 text-display font-semibold">{timeLabel}</time>
            <div className="ml-auto flex items-center gap-2">
              <ToggleGroup type="single" variant="selection" size="sm" spacing={0.5} className="border p-0.5"
                aria-label={labels.speed} value={String(speed)} onValueChange={(next) => { if (next) onSpeedChange(Number(next)); }}>
                {speeds.map((option) => (
                  <ToggleGroupItem key={option} value={String(option)} aria-label={labels.speedOption(option)}
                    className="t w-10 px-1">{option}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="text-xs text-muted-foreground" aria-hidden="true">{labels.speedUnit}</span>
              <Tooltip>
                <TooltipTrigger asChild><Button variant="ghost" size="icon-xs" aria-label={labels.helpTitle}><Info /></Button></TooltipTrigger>
                <TooltipContent side="top">{labels.help}</TooltipContent>
              </Tooltip>
            </div>
          </div>
          <div ref={track} className="relative h-31 narrow:h-36">
            {markers.map(({ milestone, left, labelWidth }) => (
              <div key={milestone.time}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Pressable aria-label={labels.jump(formatTime(milestone.time), milestone.label)}
                      aria-current={milestone === selectedMilestone || undefined}
                      className={cn('absolute top-0 flex h-6 items-center justify-center gap-1.5 rounded-xs px-1 text-ui whitespace-nowrap hover:bg-secondary aria-current:bg-secondary',
                        milestone.time <= time ? 'text-foreground' : 'text-muted-foreground')}
                      style={{ left, width: labelWidth }}
                      onClick={() => {
                        seek(milestone.time);
                        setSelectedMilestone(milestone);
                      }}>
                      <time className="t font-semibold">{formatTime(milestone.time)}</time>
                      {!compact && <span>{milestone.label}</span>}
                    </Pressable>
                  </TooltipTrigger>
                  {milestone !== selectedMilestone && <TooltipContent>{milestone.detail}</TooltipContent>}
                </Tooltip>
                <Separator orientation="vertical" aria-hidden="true"
                  className="pointer-events-none absolute top-7 bottom-7 bg-line-strong"
                  style={{ left: position(milestone.time) }} />
              </div>
            ))}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-7 flex h-11 items-end gap-px border-b border-line-strong">
              {bars.map((height, index) => (
                <span key={index} className={cn('min-w-0 flex-1 rounded-t-xs', start + index * span / 80 <= time ? 'bg-primary/80' : 'bg-secondary')}
                  style={{ height: `${height}%` }} />
              ))}
            </div>
            {ticks.map((tick) => (
              <div key={tick} aria-hidden="true" className="absolute bottom-1.5 -translate-x-1/2 text-xs text-muted-foreground" style={{ left: position(tick) }}>
                <Separator orientation="vertical" className="mx-auto h-1.5 bg-line-strong" />
                <time className="t">{formatTime(tick)}</time>
              </div>
            ))}
            <Slider className="timeline-view-slider absolute inset-x-0 bottom-7 h-15 cursor-ew-resize"
              min={start} max={end} step={1} value={[time]} disabled={start >= end}
              onValueChange={([next]) => seek(next)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'].includes(event.key)) return;
                event.preventDefault();
                const direction = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key) ? 1 : -1;
                const step = event.shiftKey || event.key.startsWith('Page') ? 600 : 60;
                seek(Math.max(start, Math.min(end, time + direction * step)));
              }}
              thumbProps={{ 'aria-label': labels.seek, 'aria-valuetext': timeLabel }} />
          </div>
          {selectedMilestone && (
            <p className="border-t pt-2.5 text-sm text-text-secondary" role="status">{selectedMilestone.detail}</p>
          )}
        </section>

        <section className="grid gap-3.5" aria-labelledby={logId}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id={logId} className="text-md">{labels.log}</h2>
            <p className="text-sm text-muted-foreground">{labels.count(log.length)}</p>
          </div>
          {log.length ? (
            <ol className="divide-y rounded-md border">
              {log.map((event) => {
                const expanded = event.id === selection && time === event.time;
                const detailId = `${logId}-${event.id.replaceAll(' ', '-')}`;
                return (
                  <li key={event.id}>
                    <Pressable aria-expanded={expanded} aria-controls={detailId}
                      className="grid w-full grid-cols-[--spacing(13)_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-strip aria-expanded:bg-secondary narrow:grid-cols-[--spacing(16)_minmax(0,1fr)_minmax(0,24%)_auto]"
                      onClick={() => seek(event.time, expanded ? undefined : event.id)}>
                      <time className="t font-semibold text-muted-foreground">{formatTime(event.time)}</time>
                      <span className="flex min-w-0 items-start gap-2">
                        {event.icon && <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-secondary text-text-secondary [&_svg]:size-3.5">{event.icon}</span>}
                        <span className="grid min-w-0 gap-1">
                          <span className="line-clamp-2 wrap-anywhere">{event.text}</span>
                          {(event.disputed || event.language) && <span className="flex flex-wrap gap-1.5">
                            {event.disputed && <Badge variant="conflict" shape="square" size="tag">Disputed</Badge>}
                            {event.language && <Badge variant="outline" shape="square" size="tag" className="uppercase">{event.language}</Badge>}
                          </span>}
                        </span>
                      </span>
                      <span className="col-start-2 row-start-2 grid min-w-0 text-ui text-muted-foreground narrow:col-start-3 narrow:row-start-1 narrow:text-right">
                        {event.reporter && <span className="truncate text-text-secondary">{event.reporter}</span>}
                        <span className="truncate" title={event.source}>{event.source}</span>
                      </span>
                      <ChevronDown aria-hidden="true" className={cn('col-start-3 row-start-1 size-4 text-muted-foreground narrow:col-start-4', expanded && 'rotate-180')} />
                    </Pressable>
                    <div id={detailId} hidden={!expanded} className="border-t bg-strip px-4 py-4">
                      {expanded && (
                        <div className="grid gap-3">
                          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-ui">
                            <div>
                              <dt className="text-muted-foreground">Source</dt>
                              <dd className="wrap-anywhere">{event.source}</dd>
                            </div>
                            {event.reporter && <div>
                              <dt className="text-muted-foreground">Reported by</dt>
                              <dd className="wrap-anywhere">{event.reporter}</dd>
                            </div>}
                          </dl>
                          <div>
                            <h3 className="mb-1 text-ui text-muted-foreground">Source message</h3>
                            <p className="text-sm wrap-anywhere whitespace-pre-wrap">{event.original ?? event.text}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">{labels.empty}</p>}
        </section>
      </div>
    </section>
  );
}
