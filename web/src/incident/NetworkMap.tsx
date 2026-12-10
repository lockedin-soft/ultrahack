import { useState } from 'react';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Pressable } from '@/components/ui/pressable';

type Point = readonly [number, number];
export type MapAsset = { id: string; label: string; point: Point; detail: string; labelSide?: 'left' };
export type MapCircuit = {
  id: string;
  label: string;
  points: readonly Point[];
  status: string;
  tone: 'normal' | 'out';
};
export type MapData = {
  label: string;
  assets: readonly MapAsset[];
  circuits: readonly MapCircuit[];
  contextPaths: readonly (readonly Point[])[];
  labels: { zoomIn: string; zoomOut: string; reset: string; network: string; assets: string };
};

const WIDTH = 800;
const HEIGHT = 460;
const points = (line: readonly Point[]) => line.map(([x, y]) => `${x},${y}`).join(' ');

export function NetworkMap({ data, selected, onSelect }: {
  data: MapData;
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const asset = data.assets.find(({ id }) => id === selected);
  const circuit = data.circuits.find(({ id }) => id === selected);
  const focus = asset?.point ?? circuit?.points[Math.floor(circuit.points.length / 2)] ?? [WIDTH / 2, HEIGHT / 2];
  const width = WIDTH / zoom;
  const height = HEIGHT / zoom;
  const left = Math.max(0, Math.min(WIDTH - width, focus[0] - width / 2));
  const top = Math.max(0, Math.min(HEIGHT - height, focus[1] - height / 2));

  return (
    <section aria-label={data.label} className="overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-medium">{data.label}</h2>
        <div className="flex gap-1">
          <Button size="icon-sm" variant="outline" aria-label={data.labels.zoomIn} disabled={zoom === 3}
            onClick={() => setZoom((value) => Math.min(value + 0.5, 3))}><Plus /></Button>
          <Button size="icon-sm" variant="outline" aria-label={data.labels.zoomOut} disabled={zoom === 1}
            onClick={() => setZoom((value) => Math.max(value - 0.5, 1))}><Minus /></Button>
          <Button size="icon-sm" variant="outline" aria-label={data.labels.reset}
            onClick={() => { setZoom(1); onSelect(undefined); }}><LocateFixed /></Button>
        </div>
      </div>
      <div className="relative aspect-[800/460] overflow-hidden bg-background">
        {/* ds-allow: chart geometry draws the supplied network and selected circuit. */}
        <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox={`${left} ${top} ${width} ${height}`} preserveAspectRatio="none">
          {data.contextPaths.map((line, index) => (
            <polyline key={index} points={points(line)} fill="none" stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />
          ))}
          {[...data.circuits].sort((a, b) => Number(a.tone === 'out') - Number(b.tone === 'out')).map((line) => (
            <polyline key={line.id} points={points(line.points)} fill="none"
              stroke={`var(--op-${line.tone})`}
              strokeWidth="2"
              strokeDasharray={line.tone === 'out' ? '5 3' : undefined}
              vectorEffect="non-scaling-stroke" />
          ))}
          {circuit && <polyline points={points(circuit.points)} fill="none" stroke="var(--primary)" strokeWidth="3" vectorEffect="non-scaling-stroke" />}
        </svg>
        {data.assets.map(({ id, label, point: [x, y], labelSide }) => {
          if (x < left || x > left + width || y < top || y > top + height) return null;
          return (
            <Pressable key={id} aria-label={label} aria-pressed={selected === id} onClick={() => onSelect(id)}
              className={cn(
                'absolute flex -translate-y-1/2 items-center gap-1 rounded-xs border border-border bg-card px-1 text-3xs font-medium whitespace-nowrap hover:border-primary aria-pressed:border-primary aria-pressed:text-primary',
                labelSide === 'left' && '-translate-x-full flex-row-reverse',
              )}
              style={{ left: `${100 * (x - left) / width}%`, top: `${100 * (y - top) / height}%` }}>
              <span aria-hidden="true" className="size-1.5 bg-primary" />{label}
            </Pressable>
          );
        })}
      </div>
      <div aria-label={data.labels.network} className="flex flex-wrap gap-2 border-t p-3">
        {data.circuits.map((line) => (
          <Pressable key={line.id} aria-label={`${line.label}, ${line.status}`} aria-pressed={selected === line.id}
            onClick={() => onSelect(line.id)} className="rounded-sm aria-pressed:bg-accent">
            <Badge variant={line.tone} shape="square">{line.label}</Badge>
          </Pressable>
        ))}
      </div>
      <div aria-label={data.labels.assets} className="flex flex-wrap gap-1 border-t p-3">
        {data.assets.map(({ id, label }) => (
          <Button key={id} size="xs" variant="ghost" aria-pressed={selected === id}
            onClick={() => onSelect(id)} className="aria-pressed:bg-accent">{label}</Button>
        ))}
      </div>
      {(asset || circuit) && (
        <p role="status" className="border-t px-4 py-3 text-muted-foreground">
          <strong className="text-foreground">{asset?.label ?? circuit?.label}</strong>
          {' · '}{asset?.detail ?? circuit?.status}
        </p>
      )}
    </section>
  );
}
