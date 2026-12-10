import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Info, Pause, Play, SkipBack } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useReplayScrubber } from './use-replay-scrubber';
import './timeline-view.css';

type TimelineMilestone = {
  time: number;
  label: string;
  detail: string;
};

type TimelineViewProps = {
  eventTimes: readonly number[];
  children: ReactNode;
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
  onScrubStart?: () => void;
  onTogglePlayback: () => void;
  onRestart: () => void;
  onSpeedChange: (speed: number) => void;
  labels: {
    title: string; region: string; play: string; pause: string; restart: string;
    seek: string; speed: string; speedUnit: string; end: string; complete: string;
    helpTitle: string; help: string;
    speedOption: (speed: number) => string;
    status: (time: string) => string;
    jump: (time: string, text: string) => string;
  };
};

export function TimelineView({
  eventTimes, children, milestones, start, end, time, tickInterval, playing, speed, speeds, formatTime,
  onSeek, onScrubStart, onTogglePlayback, onRestart, onSpeedChange, labels,
}: TimelineViewProps) {
  const titleId = useId();
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selectedMilestone, setSelectedMilestone] = useState<TimelineMilestone>();
  const compact = width < 550;
  const span = Math.max(1, end - start);
  const position = (value: number) => `${100 * (value - start) / span}%`;
  const scrub = useReplayScrubber(time, seek, onScrubStart);
  const timeLabel = formatTime(scrub.time);
  const inRange = useMemo(() => eventTimes.filter((event) => event >= start && event <= end), [eventTimes, start, end]);
  const bars = useMemo(() => {
    const bucket = span / 80;
    const density = Array.from({ length: 80 }, (_, index) => {
      const from = start + index * bucket;
      return inRange.reduce((sum, event) => {
        if (event > from + bucket || event < from - bucket * 6) return sum;
        return sum + Math.exp(-Math.max(0, from - event) / (span / 25));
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

  function seek(value: number) {
    setSelectedMilestone(undefined);
    onSeek(value);
  }

  return (
    <section aria-labelledby={titleId} className="font-display-scope">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h1 id={titleId} className="text-xl">{labels.title}</h1>
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-line-strong bg-secondary px-2 py-1 text-ui text-text-secondary">
          <span>{time >= end ? labels.complete : labels.status(timeLabel)}</span>
          {time < end && <Button variant="outline" size="xs" onClick={() => seek(end)}>{labels.end}</Button>}
        </div>
      </header>

      <div className="mx-auto grid max-w-[calc(var(--breakpoint-full)+var(--spacing)*8)] gap-7 px-4 py-5 narrow:px-5 narrow:py-6">
        <section aria-label={labels.region} className="grid gap-3.5 rounded-md border bg-strip px-5 pt-5 pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="icon" aria-label={playing ? labels.pause : labels.play} disabled={start >= end}
              onClick={() => { setSelectedMilestone(undefined); onTogglePlayback(); }}>
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
            <Button variant="outline" size="icon" aria-label={labels.restart} disabled={start >= end}
              onClick={() => { setSelectedMilestone(undefined); onRestart(); }}><SkipBack /></Button>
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
                <TooltipContent side="top" className="font-display-scope">{labels.help}</TooltipContent>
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
                  {milestone !== selectedMilestone && <TooltipContent className="font-display-scope">{milestone.detail}</TooltipContent>}
                </Tooltip>
                <Separator orientation="vertical" aria-hidden="true"
                  className="pointer-events-none absolute top-7 bottom-7 bg-line-strong"
                  style={{ left: position(milestone.time) }} />
              </div>
            ))}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-7 flex h-11 items-end gap-px border-b border-line-strong">
              {bars.map((height, index) => (
                <span key={index} className={cn('min-w-0 flex-1 rounded-t-xs', start + index * span / 80 <= scrub.time ? 'bg-primary/80' : 'bg-secondary')}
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
              min={start} max={end} step={1} value={[scrub.time]} disabled={start >= end}
              {...scrub.handlers}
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

        {children}
      </div>
    </section>
  );
}
