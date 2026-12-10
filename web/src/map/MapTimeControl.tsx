import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type MapTimeOption = { id: string; label: string; title: string };

/** A map overlay that picks one of several timelines and a moment in it. Times are minutes since midnight. */
export function MapTimeControl({ options, value, onValueChange, start, end, minute, onMinuteChange, format, label, timeLabel }: {
  options: MapTimeOption[];
  value: string;
  onValueChange: (id: string) => void;
  start: number;
  end: number;
  minute: number;
  onMinuteChange: (minute: number) => void;
  format: (minute: number) => string;
  label: string;
  timeLabel: string;
}) {
  const current = options.find(({ id }) => id === value);
  return (
    <section aria-label={label} className="mx-auto grid w-full max-w-xl gap-2 rounded-lg border bg-card px-3 py-2.5 shadow-float">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <ToggleGroup type="single" variant="selection" size="xs" spacing={1} value={value} aria-label={label}
          onValueChange={(next) => { if (next) onValueChange(next); }}>
          {options.map(({ id, label: short, title }) => (
            <ToggleGroupItem key={id} value={id} aria-label={`${short}: ${title}`}>{short}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">{current?.title}</span>
        <time className="text-sm font-semibold tabular-nums">{format(minute)}</time>
      </div>
      <Slider track="thin" min={start} max={end} step={1} value={[minute]} onValueChange={([next]) => onMinuteChange(next)}
        thumbProps={{ 'aria-label': timeLabel, 'aria-valuetext': format(minute) }} />
      <div aria-hidden="true" className="flex justify-between text-3xs text-muted-foreground tabular-nums">
        <span>{format(start)}</span><span>{format(end)}</span>
      </div>
    </section>
  );
}
