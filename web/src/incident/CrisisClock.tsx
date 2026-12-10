import { useEffect } from 'react';
import { Pause, Play, SkipForward } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useReplayScrubber } from '@/timeline/use-replay-scrubber';
import { clockOf } from './model';

/** Exercise seconds per real second. 1 is live: the clock runs at the speed of the wall clock. */
export type ClockSpeed = 1 | 900 | 1800 | 7200;
const SPEEDS: { value: ClockSpeed; label: string }[] = [
  { value: 1, label: 'Live' }, { value: 900, label: '15' }, { value: 1800, label: '30' }, { value: 7200, label: '120' },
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
export function CrisisClock({ now, start, end, playing, speed, onChange, onPlayingChange, onSpeedChange, className, compact = false }: {
  now: number;
  start: number;
  end: number;
  playing: boolean;
  speed: ClockSpeed;
  onChange: (next: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onSpeedChange: (speed: ClockSpeed) => void;
  className?: string;
  compact?: boolean;
}) {
  const scrub = useReplayScrubber(now, (time) => {
    onPlayingChange(false);
    onChange(time);
  }, () => onPlayingChange(false));
  return (
    <div role="group" aria-label="Crisis clock" className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', className)}>
      <Button size={compact ? 'icon-sm' : 'icon'} aria-label={playing ? 'Pause the crisis clock' : 'Run the crisis clock'}
        onClick={() => { if (!playing && now >= end) onChange(start); onPlayingChange(!playing); }}>
        {playing ? <Pause /> : <Play />}
      </Button>
      <span className="grid leading-tight">
        <span className="text-3xs text-muted-foreground">{playing && speed === 1 ? 'Running live' : playing ? 'Replaying' : 'Paused at'}</span>
        <time className="t text-lg text-foreground">{clockOf(scrub.time, true)}</time>
      </span>
      <div className="grid min-w-48 flex-1 gap-1">
        <Slider track="thin" value={[scrub.time]} min={start} max={end} step={60} {...scrub.handlers}
          thumbProps={{ 'aria-label': 'Crisis time', 'aria-valuetext': clockOf(scrub.time) }} />
        <span aria-hidden="true" className="flex justify-between text-3xs text-muted-foreground">
          <span className="t">{clockOf(start)}</span><span className="t">{clockOf(end)}</span>
        </span>
      </div>
      <ToggleGroup type="single" size="xs" variant="selection" value={String(speed)} aria-label="Clock speed"
        onValueChange={(value) => { if (value) { onSpeedChange(Number(value) as ClockSpeed); onPlayingChange(true); } }}>
        {SPEEDS.map(({ value, label }) => <ToggleGroupItem key={value} value={String(value)} className="t">{label}</ToggleGroupItem>)}
      </ToggleGroup>
      {!compact && <span className="text-3xs text-muted-foreground">min/s</span>}
      <Button size="xs" variant="outline" disabled={now >= end} onClick={() => { onPlayingChange(false); onChange(end); }}>
        <SkipForward />End of day
      </Button>
    </div>
  );
}
