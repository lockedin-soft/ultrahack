import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Info, Pause, Play, SkipBack } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { timelineStep, timelineTicks, type TimelineTimeFormat } from '@/incident/timeline-time';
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
  playing: boolean;
  speed: number;
  speeds: readonly number[];
  formatTime: TimelineTimeFormat;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  onTogglePlayback: () => void;
  onRestart: () => void;
  onSpeedChange: (speed: number) => void;
  labels: {
    title: string; region: string; play: string; pause: string; restart: string;
    seek: string; speed: string; speedUnit: string; end: string;
    helpTitle: string; help: string;
    speedOption: (speed: number) => string;
    jump: (time: string, text: string) => string;
  };
};

export function TimelineView({
  eventTimes, children, milestones, start, end, time, playing, speed, speeds, formatTime,
  onSeek, onScrubStart, onTogglePlayback, onRestart, onSpeedChange, labels,
}: TimelineViewProps) {
  const titleId = useId();
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selectedMilestone, setSelectedMilestone] = useState<TimelineMilestone>();
  const compact = width < 550;
  const span = Math.max(0.001, end - start);
  const step = timelineStep(span);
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

  const ticks = timelineTicks(start, end, compact ? 4 : 7);

  function seek(value: number) {
    setSelectedMilestone(undefined);
    onSeek(value);
  }

  return (
    <section aria-labelledby={titleId} className="min-h-full bg-background">
      <div className="mx-auto grid max-w-7xl gap-4 px-4 pb-8 pt-5 narrow:px-6">
        <h1 id={titleId} className="text-display font-semibold tracking-tighter">{labels.title}</h1>
        <section aria-label={labels.region} className="rounded-md border bg-card px-4 pt-3 pb-2">
          <Collapsible className="group/activity-replay">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="icon-sm" aria-label={playing ? labels.pause : labels.play} disabled={start >= end}
                onClick={() => { setSelectedMilestone(undefined); onTogglePlayback(); }}>
                {playing ? <Pause /> : <Play />}
              </Button>
              <p className="flex flex-wrap items-baseline gap-2">
                <span className="text-ui text-text-secondary">{playing ? 'Replaying at' : 'As of'}</span>
                <time className="t text-sm font-medium">{timeLabel}</time>
              </p>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="ml-auto text-ui">
                  Playback options <ChevronDown className="transition-transform group-data-[state=open]/activity-replay:rotate-180" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
              <Button variant="outline" size="sm" disabled={start >= end}
                onClick={() => { setSelectedMilestone(undefined); onRestart(); }}><SkipBack />{labels.restart}</Button>
              <ToggleGroup type="single" variant="selection" size="sm" spacing={0.5}
                aria-label={labels.speed} value={String(speed)} onValueChange={(next) => { if (next) onSpeedChange(Number(next)); }}>
                {speeds.map((option) => (
                  <ToggleGroupItem key={option} value={String(option)} aria-label={labels.speedOption(option)}
                    className="t w-10 px-1 text-ui">{option}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="text-ui text-text-secondary">{labels.speedUnit}</span>
              <Button variant="outline" size="sm" disabled={time >= end} onClick={() => seek(end)}>{labels.end}</Button>
              <Tooltip>
                <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={labels.helpTitle}><Info /></Button></TooltipTrigger>
                <TooltipContent side="top">{labels.help}</TooltipContent>
              </Tooltip>
            </CollapsibleContent>
          </Collapsible>
          <div ref={track} className={cn('relative', markers.length ? 'h-31 narrow:h-36' : 'h-20')}>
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
            {ticks.map((tick, index) => (
              <div key={tick} aria-hidden="true" className={cn('absolute bottom-1.5 text-ui text-text-secondary whitespace-nowrap', index === ticks.length - 1 ? '-translate-x-full' : index > 0 && '-translate-x-1/2')} style={{ left: position(tick) }}>
                <Separator orientation="vertical" className="mx-auto h-1.5 bg-line-strong" />
                <time className="t">{formatTime(tick, span <= 60)}</time>
              </div>
            ))}
            <Slider className="timeline-view-slider absolute inset-x-0 bottom-7 h-15 cursor-ew-resize"
              min={start} max={end} step={step} value={[scrub.time]} disabled={start >= end}
              {...scrub.handlers}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'].includes(event.key)) return;
                event.preventDefault();
                const direction = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key) ? 1 : -1;
                const stride = event.shiftKey || event.key.startsWith('Page') ? step * 10 : step;
                seek(Math.max(start, Math.min(end, time + direction * stride)));
              }}
              thumbProps={{ 'aria-label': labels.seek, 'aria-valuetext': formatTime(scrub.time, true) }} />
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
