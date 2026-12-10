import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type MapOption = { id: string; label: string; title: string };

export function MapOptionPicker({ options, value, onValueChange, label }: {
  options: MapOption[];
  value: string;
  onValueChange: (id: string) => void;
  label: string;
}) {
  const current = options.find(({ id }) => id === value);
  return (
    <section aria-label={label} className="mx-auto grid w-full max-w-xl gap-2 rounded-lg border bg-card px-3 py-2.5 shadow-float">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <ToggleGroup type="single" variant="selection" size="xs" spacing={1} value={value} aria-label={label}
          onValueChange={(next) => { if (next) onValueChange(next); }}>
          {options.map(({ id, label: short, title }) => (
            <ToggleGroupItem key={id} value={id} aria-label={short === title ? title : `${short}: ${title}`}>{short}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        {current && current.title !== current.label && <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">{current.title}</span>}
      </div>
    </section>
  );
}
