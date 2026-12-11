import { useEffect } from 'react';
import { ChevronDown, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useReplayScrubber } from '@/timeline/use-replay-scrubber';
import { clockOf } from './model';
import { timelineStep, type TimelineTimeFormat } from './timeline-time';

/** Exercise seconds per real second. */
export type ClockSpeed = 1 | 900 | 1800 | 7200;
const SPEEDS: { value: ClockSpeed; label: string }[] = [
  { value: 1, label: 'Real time' }, { value: 900, label: '15 min/s' }, { value: 1800, label: '30 min/s' }, { value: 7200, label: '120 min/s' },
];
const TICK_INTERVAL_MS = 100;

/** Runs the crisis clock: advances `now` while playing and stops at the end of the exercise. */
export function useCrisisClock({ now, end, playing, speed, onChange, onStop }: {
  now: number; end: number; playing: boolean; speed: ClockSpeed; onChange: (next: number) => void; onStop: () => void;
}) {
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => onChange(Math.min(end, now + speed * TICK_INTERVAL_MS / 1000)), TICK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [playing, speed, now, end, onChange]);
  useEffect(() => { if (playing && now >= end) onStop(); }, [playing, now, end, onStop]);
}

/** The crisis clock: what every screen shows is what was known at this time. Scrub to replay the crisis. */
export function CrisisClock({
  now, start, end, playing, speed, onChange, onPlayingChange, onSpeedChange, onRestart,
  className, showTrack = true, formatTime = clockOf,
}: {
  now: number;
  start: number;
  end: number;
  playing: boolean;
  speed: ClockSpeed;
  onChange: (next: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onSpeedChange: (speed: ClockSpeed) => void;
  onRestart?: () => void;
  className?: string;
  showTrack?: boolean;
  formatTime?: TimelineTimeFormat;
}) {
  const hasRange = end > start;
  const step = timelineStep(end - start);

  function seek(next: number) {
    onPlayingChange(false);
    onChange(next);
  }

  const scrub = useReplayScrubber(now, seek, () => onPlayingChange(false));

  return (
    <Collapsible role="group" aria-label="Crisis clock" className={cn('group/replay', className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-ui text-text-secondary">{playing ? 'Replaying at' : 'As of'}</span>
          <time className="t text-sm font-medium text-foreground">{formatTime(scrub.time)}</time>
        </p>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="shrink-0 text-ui">
            Replay controls <ChevronDown className="transition-transform group-data-[state=open]/replay:rotate-180" />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="mt-2 border-t pt-3">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <Button size="icon-sm" aria-label={playing ? 'Pause replay' : 'Play replay'} disabled={!hasRange}
            onClick={() => { if (!playing && now >= end) onChange(start); onPlayingChange(!playing); }}>
            {playing ? <Pause /> : <Play />}
          </Button>
          {onRestart && (
            <Button size="icon-sm" variant="ghost" aria-label="Replay from start" title="Replay from start" onClick={onRestart} disabled={!hasRange}><SkipBack /></Button>
          )}
          <time className="t self-center text-sm font-medium">{formatTime(playing ? Math.floor(scrub.time) : scrub.time, true)}</time>
          {showTrack && (
            <div className="grid min-w-48 flex-1 gap-1">
              <Slider track="thin" value={[scrub.time]} min={start} max={end} step={step} disabled={!hasRange} {...scrub.handlers}
                thumbProps={{ 'aria-label': 'Crisis time', 'aria-valuetext': formatTime(scrub.time, true) }} />
              <span aria-hidden="true" className="flex justify-between gap-2 text-ui text-text-secondary">
                <span className="t">{formatTime(start)}</span><span className="t">{formatTime(end)}</span>
              </span>
            </div>
          )}
          <div className={cn('flex flex-wrap items-center gap-2', !showTrack && 'narrow:ml-auto')}>
            <Select value={String(speed)} onValueChange={(value) => onSpeedChange(Number(value) as ClockSpeed)} disabled={!hasRange}>
              <SelectTrigger size="sm" aria-label="Replay speed"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectGroup>{SPEEDS.map(({ value, label }) => <SelectItem key={value} value={String(value)}>{label}</SelectItem>)}</SelectGroup>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" className="text-ui" disabled={!hasRange || now >= end} onClick={() => seek(end)}>
              <SkipForward />Jump to end
            </Button>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
