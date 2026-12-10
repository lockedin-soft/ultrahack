import { useMemo, type KeyboardEvent } from 'react';
import { Clock, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useReplayScrubber } from './use-replay-scrubber';
import './replay-timeline.css';

type ReplayTimelineProps = {
  start: number;
  end: number;
  time: number;
  dateLabel: string;
  events: readonly number[];
  playing: boolean;
  speed: number;
  speeds: readonly number[];
  formatTime: (time: number) => string;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  onTogglePlayback: () => void;
  onSpeedChange: (speed: number) => void;
  labels: {
    region: string;
    play: string;
    pause: string;
    seek: string;
    end: string;
    speed: string;
    speedUnit: string;
    speedOption: (speed: number) => string;
  };
};

export function ReplayTimeline({
  start, end, time, dateLabel, events, playing, speed, speeds, formatTime,
  onSeek, onScrubStart, onTogglePlayback, onSpeedChange, labels,
}: ReplayTimelineProps) {
  const bucketWidth = (end - start) / 80;
  const density = useMemo(() => {
    const decay = Math.max(2, (end - start) / 25);
    return Array.from({ length: 80 }, (_, index) => {
      const from = start + bucketWidth * index;
      const to = from + bucketWidth;
      return events.reduce((sum, event) => {
        if (event > to || event < from - bucketWidth * 6) return sum;
        return sum + Math.exp(-Math.max(0, from - event) / decay);
      }, 0);
    });
  }, [start, end, bucketWidth, events]);
  const peak = Math.max(...density);
  const PlaybackIcon = playing ? Pause : Play;
  const scrub = useReplayScrubber(time, onSeek, onScrubStart);
  const timeLabel = formatTime(Math.floor(scrub.time));

  function onScrubKey(event: KeyboardEvent<HTMLSpanElement>) {
    const forward = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key);
    const backward = ['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key);
    if (!forward && !backward) return;
    event.preventDefault();
    const step = event.shiftKey || event.key.startsWith('Page') ? 10 : 1;
    onSeek(Math.max(start, Math.min(end, Math.round(time) + (forward ? step : -step))));
  }

  return (
    <section className="replay-timeline flex min-w-0 items-center gap-4 rounded-md border border-line-strong bg-secondary py-2 pr-3 pl-2 shadow-menu"
      aria-label={labels.region}>
      <div className="flex flex-none items-center gap-2.5 rounded-md border border-line-strong bg-strip py-1 pr-3 pl-1">
        <Button size="icon-lg" onClick={onTogglePlayback} aria-label={playing ? labels.pause : labels.play} disabled={start >= end}>
          <PlaybackIcon className="fill-current" />
        </Button>
        <span className="flex min-w-10.5 flex-col gap-1 pr-1 leading-none">
          <span className="text-2xs text-muted-foreground">{dateLabel}</span>
          <time className="text-sm tabular-nums">{timeLabel}</time>
        </span>
      </div>
      <div className="replay-timeline-scrub flex min-w-20 flex-1 flex-col gap-1">
        <div className="relative h-8">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bottom-1.75 flex items-end gap-0.25 opacity-60">
            {density.map((value, index) => (
              <span key={index} data-elapsed={start + bucketWidth * index <= scrub.time}
                className="replay-timeline-bar flex-1 rounded-t-xs"
                style={{ height: Math.max(8, peak ? Math.round(value / peak * 100) : 0) + '%' }} />
            ))}
          </div>
          <Slider track="thin" className="absolute inset-0 cursor-ew-resize pt-5"
            min={start} max={end} step={1 / 60} value={[scrub.time]} disabled={start >= end}
            {...scrub.handlers} onKeyDown={onScrubKey}
            thumbProps={{ 'aria-label': labels.seek, 'aria-valuetext': timeLabel }} />
        </div>
        <div aria-hidden="true" className="flex justify-between text-2xs leading-none text-muted-foreground tabular-nums max-compact:hidden">
          <span>{formatTime(start)}</span><span>{formatTime(end)}</span>
        </div>
      </div>
      <div className="replay-timeline-end flex flex-none items-stretch gap-3">
        <Button variant="outline" size="sm" className="h-auto self-stretch" onClick={() => onSeek(end)} disabled={!playing && time >= end}>
          <Clock data-icon="inline-start" />{labels.end}
        </Button>
        <span className="flex flex-none items-center gap-2">
          <ToggleGroup type="single" variant="selection" size="sm" spacing={0.5} className="border border-border p-0.5"
            aria-label={labels.speed} value={String(speed)} onValueChange={(next) => { if (next) onSpeedChange(Number(next)); }}>
            {speeds.map((option) => (
              <ToggleGroupItem key={option} value={String(option)} aria-label={labels.speedOption(option)}
                className="w-10 px-1 tabular-nums">{option}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="text-2xs text-muted-foreground max-compact:hidden" aria-hidden="true">{labels.speedUnit}</span>
        </span>
      </div>
    </section>
  );
}
