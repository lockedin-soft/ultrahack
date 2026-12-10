import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Info, Pause, Play, SkipBack } from 'lucide-react';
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
  icon?: ReactNode;
};

type TimelineViewProps = {
  events: readonly TimelineEvent[];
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
  events, start, end, time, tickInterval, playing, speed, speeds, formatTime,
  onSeek, onTogglePlayback, onRestart, onSpeedChange, labels,
}: TimelineViewProps) {
  const titleId = useId();
  const logId = useId();
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selection, setSelection] = useState<string>();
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
    const rows = [-Infinity, -Infinity, -Infinity];
    return inRange.map((event) => {
      const fraction = (event.time - start) / span;
      const x = fraction * width;
      const labelWidth = Math.min((event.text.length + 6) * 6.6 + 8, width * 0.28);
      const left = Math.max(0, Math.min(x, width - labelWidth));
      const row = rows.findIndex((previous) => left > previous + 6);
      if (row >= 0) rows[row] = left + labelWidth;
      return { event, row, left, labelWidth };
    });
  }, [inRange, span, start, width]);

  const tickStride = tickInterval * Math.max(1, Math.ceil(span / tickInterval / Math.max(1, width / 42)));
  const ticks: number[] = [];
  if (tickStride > 0) {
    for (let tick = Math.ceil(start / tickStride) * tickStride; tick <= end; tick += tickStride) ticks.push(tick);
  }

  function seek(value: number, id?: string) {
    setSelection(id);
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
              onClick={() => { setSelection(undefined); onTogglePlayback(); }}>
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
            <Button variant="outline" size="icon" aria-label={labels.restart} disabled={start >= end}
              onClick={() => { setSelection(undefined); onRestart(); }}><SkipBack /></Button>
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
          <div ref={track} className="relative h-47.5 narrow:h-52.5">
            {markers.map(({ event, row, left, labelWidth }) => (
              <div key={event.id}>
                {row >= 0 && (
                  <Pressable title={event.text} aria-label={labels.jump(formatTime(event.time), event.text)}
                    className={cn('absolute flex items-baseline gap-1.5 px-0.5 text-left text-ui hover:underline',
                      event.time <= time ? 'text-foreground' : 'text-text-faint')}
                    style={{ left, width: labelWidth, top: `calc(var(--spacing) * ${row * 5.25})` }}
                    onClick={() => seek(event.time, event.id)}>
                    <time className="t shrink-0 font-semibold">{formatTime(event.time)}</time>
                    <span className="truncate">{event.text}</span>
                  </Pressable>
                )}
                <Separator orientation="vertical" aria-hidden="true" className={cn('pointer-events-none absolute bottom-7',
                  event.time <= time ? 'bg-text-faint' : 'bg-border')}
                  style={{ left: position(event.time), top: `calc(var(--spacing) * ${row >= 0 ? row * 5.25 + 4.5 : 15.75})` }} />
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
        </section>

        <section className="grid gap-3.5" aria-labelledby={logId}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id={logId} className="text-md">{labels.log}</h2>
            <p className="text-sm text-muted-foreground">{labels.count(log.length)}</p>
          </div>
          {log.length ? (
            <ol className="divide-y rounded-md border">
              {log.map((event) => (
                <li key={event.id}>
                  <Pressable aria-current={event.id === selection && time === event.time || undefined}
                    className="grid w-full grid-cols-[--spacing(13)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 px-4 py-3 text-left text-sm hover:bg-strip aria-current:bg-secondary narrow:grid-cols-[--spacing(16)_minmax(0,1fr)_minmax(0,24%)]"
                    onClick={() => seek(event.time, event.id)}>
                    <time className="t font-semibold text-muted-foreground">{formatTime(event.time)}</time>
                    <span className="flex min-w-0 items-center gap-2 break-words">
                      {event.icon && <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-secondary text-text-secondary [&_svg]:size-3.5">{event.icon}</span>}
                      <span className="min-w-0">{event.text}</span>
                    </span>
                    <span className="col-start-2 truncate text-ui text-muted-foreground narrow:col-start-3 narrow:text-right" title={event.source}>{event.source}</span>
                  </Pressable>
                </li>
              ))}
            </ol>
          ) : <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">{labels.empty}</p>}
        </section>
      </div>
    </section>
  );
}
