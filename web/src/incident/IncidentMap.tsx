import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { belgiumOverview, type IncidentMapData, type Point } from './incident-map';
import { stateTone } from './model';

const points = (line: readonly Point[]) => line.map(([x, y]) => `${x},${y}`).join(' ');
const polygonPath = (outline: readonly (readonly Point[])[]) => outline.map((ring) => `M${points(ring)}Z`).join(' ');
const belgiumPath = polygonPath(belgiumOverview.outline);
const neighbouringPaths = belgiumOverview.neighbouringLand.map(polygonPath);
/** The smallest area the map shows, in km, so one station does not fill the whole frame. */
const MIN_SPAN = 36;
const ZOOMS = [1, 1.6, 2.6, 4];
const CITY_LABEL_POSITION = {
  right: 'left-1.5 -translate-y-1/2',
  left: 'right-1.5 -translate-y-1/2',
  above: 'bottom-1.5 -translate-x-1/2',
  below: 'top-1.5 -translate-x-1/2',
} as const;
type LabelSide = keyof typeof CITY_LABEL_POSITION;
const CITY_LABEL_SIDES: LabelSide[] = ['right', 'left', 'above', 'below'];

/**
 * A flat drawing of the involved grid: the incident's lines and stations in their state colours over the quiet 220/380 kV grid.
 * It fits the involved assets on first view. `compact` hides controls and secondary labels for previews.
 */
export function IncidentMap({ data, compact = false, countryOverview = false, fitAssets = false, legend = true, selected, onSelect, label }: {
  data: IncidentMapData;
  compact?: boolean;
  countryOverview?: boolean;
  /** Frame the involved assets while retaining the country basemap. */
  fitAssets?: boolean;
  /** The count of assets by state under the map. Off in thumbnails. */
  legend?: boolean;
  selected?: string;
  onSelect?: (id: string | undefined) => void;
  label: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(4 / 3);
  const [frameWidth, setFrameWidth] = useState(400);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) { setAspect(width / height); setFrameWidth(width); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const selectedLine = data.lines.find(({ id }) => id === selected);
  const selectedStation = data.stations.find(({ id }) => id === selected);
  const useCountryBounds = countryOverview && (!fitAssets || (!data.lines.length && !data.stations.length));
  const box = useMemo(() => {
    const [minX, minY, maxX, maxY] = useCountryBounds ? belgiumOverview.focus : data.focus;
    const centre = selectedStation?.point
      ?? (selectedLine ? selectedLine.points[Math.floor(selectedLine.points.length / 2)] : undefined)
      ?? [(minX + maxX) / 2, (minY + maxY) / 2];
    // Leave room for labels beyond the edge of the focused area.
    const padding = useCountryBounds ? 1.2 : 1.5;
    let width = Math.max(MIN_SPAN, (maxX - minX) * padding);
    let height = Math.max(MIN_SPAN / aspect, (maxY - minY) * padding);
    if (width / height > aspect) height = width / aspect; else width = height * aspect;
    width /= ZOOMS[zoom];
    height /= ZOOMS[zoom];
    return { x: centre[0] - width / 2, y: centre[1] - height / 2, width, height };
  }, [data.focus, useCountryBounds, aspect, zoom, selectedLine, selectedStation]);

  const at = ([x, y]: Point) => ({ left: `${100 * (x - box.x) / box.width}%`, top: `${100 * (y - box.y) / box.height}%` });
  const inside = ([x, y]: Point) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  const tally = new Map<keyof typeof stateTone, number>();
  for (const { state } of [...data.lines, ...data.stations]) if (state !== 'endpoint') tally.set(state, (tally.get(state) ?? 0) + 1);
  const counts = [...tally].map(([state, count]) => ({ state, count })).sort((a, b) => b.count - a.count);
  const info = selectedLine ?? selectedStation;

  // Labels go on in order of severity. A label that would overlap one already placed is left off; its marker stays.
  const PRIORITY = { out: 0, atRisk: 1, underControl: 2, restored: 3, planned: 4, normal: 5, unknown: 6, endpoint: 7 } as const;
  const toPx = ([px, py]: Point) => [(px - box.x) / box.width * frameWidth, (py - box.y) / box.height * frameWidth / aspect];
  // Every marker is an obstacle, so a label never runs through another station.
  const placed = data.stations.filter(({ point }) => inside(point)).map(({ id, point }) => {
    const [x, y] = toPx(point);
    return { id, x0: x - 6, x1: x + 6, y0: y - 6, y1: y + 6 };
  });
  function placeLabel(id: string, label: string, point: Point, side: LabelSide = 'right') {
    if (!inside(point)) return false;
    const [x, y] = toPx(point);
    const width = 6 + label.length * 6;
    const x0 = side === 'right' ? x + 8 : side === 'left' ? x - 8 - width : x - width / 2;
    const y0 = side === 'above' ? y - 21 : side === 'below' ? y + 7 : y - 7;
    const rect = { id, x0, x1: x0 + width, y0, y1: y0 + 14 };
    if (rect.x0 < 0 || rect.x1 > frameWidth || rect.y0 < 0 || rect.y1 > frameWidth / aspect) return false;
    if (placed.some((o) => o.id !== id && rect.x0 < o.x1 && rect.x1 > o.x0 && rect.y0 < o.y1 && rect.y1 > o.y0)) return false;
    placed.push(rect);
    return true;
  }
  const labelled = new Set([...data.stations].sort((a, b) => PRIORITY[a.state] - PRIORITY[b.state])
    .filter(({ id, label, point }) => placeLabel(id, label, point)).map(({ id }) => id));
  const labelledStationNames = new Set(data.stations.filter(({ id }) => labelled.has(id)).map(({ label }) => label));
  const places = countryOverview ? [
    ...belgiumOverview.countries.map((place) => ({ ...place, country: true })),
    ...belgiumOverview.cities.map((place) => ({ ...place, country: false })),
  ].flatMap((place) => {
    const { label, point } = place;
    if (labelledStationNames.has(label)) return [];
    const side = CITY_LABEL_SIDES.find((side) => placeLabel(`place-${label}`, label, point, side));
    return side ? [{ ...place, side }] : [];
  }) : [];

  return (
    <div className="flex size-full min-h-0 flex-col">
      <div ref={frame} aria-label={label} role="img" className="relative min-h-0 flex-1 overflow-hidden bg-background"
        style={countryOverview ? { backgroundColor: 'var(--map-water)' } : undefined}>
        {/* ds-allow: map geometry. The drawing plane comes from the grid data, colours from the --op-* tokens. */}
        <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} preserveAspectRatio="none">
          {countryOverview && neighbouringPaths.map((path, index) => (
            <path key={index} d={path} fill="var(--map-river)" fillRule="evenodd" stroke="var(--map-boundary)"
              strokeOpacity={0.65} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {countryOverview && <path d={belgiumPath} fill="var(--map-land)" fillRule="evenodd" stroke="var(--map-boundary)"
            strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          {data.background.map((line, index) => (
            <polyline key={index} points={points(line)} fill="none" stroke="var(--line-strong)" strokeOpacity={0.55} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {data.lines.map((line) => {
            const tone = stateTone[line.state];
            const active = line.id === selected;
            return (
              <g key={line.id}>
                {active && <polyline points={points(line.points)} fill="none" stroke="var(--primary)" strokeOpacity={0.35} strokeWidth={9} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
                <polyline points={points(line.points)} fill="none" stroke={tone.colour} strokeWidth={line.state === 'out' ? 3.5 : 2.5}
                  strokeDasharray={tone.dashed || line.state === 'planned' ? '6 4' : undefined} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            );
          })}
        </svg>

        {places.map(({ label, point, side, country }) => (
          <span key={label} className="pointer-events-none absolute text-3xs text-text-tertiary" style={at(point)}>
            {!country && <span className="absolute size-1 -translate-1/2 rounded-full bg-text-tertiary" />}
            <span className={cn('absolute whitespace-nowrap', CITY_LABEL_POSITION[side],
              country ? 'font-semibold uppercase tracking-wide' : 'rounded-xs bg-background/80 px-0.5')}>{label}</span>
          </span>
        ))}

        {data.lines.filter(({ disputed, points: p }) => disputed && inside(p[Math.floor(p.length / 2)])).map((line) => (
          <span key={`q-${line.id}`} aria-hidden="true"
            className="absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-iq-conflict bg-background text-3xs font-bold text-iq-conflict"
            style={at(line.points[Math.floor(line.points.length / 2)])}>?</span>
        ))}

        {data.stations.filter(({ point }) => inside(point)).map((station) => {
          const endpoint = station.state === 'endpoint';
          const tone = station.state === 'endpoint' ? undefined : stateTone[station.state];
          const showLabel = labelled.has(station.id);
          const marker = (
            <>
              <span aria-hidden="true" className={cn('size-2.5 shrink-0 border-2 bg-background', endpoint && 'size-2 border-line-strong')}
                style={tone && { borderColor: tone.colour }} />
              {showLabel && <span className={cn('rounded-xs bg-background/80 px-0.5 whitespace-nowrap',
                endpoint ? 'text-text-tertiary' : 'font-semibold text-foreground')}>{station.label}</span>}
            </>
          );
          const className = 'absolute flex -translate-x-1 -translate-y-1/2 items-center gap-1 text-ui';
          return onSelect && !compact ? (
            <Pressable key={station.id} aria-pressed={station.id === selected} aria-label={`${station.label}: ${station.note}`}
              onClick={() => onSelect(station.id === selected ? undefined : station.id)}
              className={cn(className, 'hover:text-primary aria-pressed:[&>span:last-child]:text-primary')} style={at(station.point)}>
              {marker}
            </Pressable>
          ) : <span key={station.id} className={className} style={at(station.point)}>{marker}</span>;
        })}

        {!compact && (
          <div className="absolute right-2 bottom-2 flex flex-col gap-1">
            <Button size="icon-sm" variant="outline" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1}
              onClick={() => setZoom((value) => Math.min(value + 1, ZOOMS.length - 1))}><Plus /></Button>
            <Button size="icon-sm" variant="outline" aria-label="Zoom out" disabled={zoom === 0}
              onClick={() => setZoom((value) => Math.max(value - 1, 0))}><Minus /></Button>
            <Button size="icon-sm" variant="outline" aria-label="Fit the incident area"
              onClick={() => { setZoom(0); onSelect?.(undefined); }}><LocateFixed /></Button>
          </div>
        )}
      </div>

      {legend && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-ui text-text-secondary">
        {counts.map(({ state, count }) => (
          <span key={state} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-0.5 w-3" style={{ background: stateTone[state].colour }} />
            <span className="t text-foreground">{count}</span> {stateTone[state].label.toLowerCase()}
          </span>
        ))}
        {data.lines.some(({ disputed }) => disputed) && (
          <span className="flex items-center gap-1 text-iq-conflict">? <span className="text-muted-foreground">sources disagree</span></span>
        )}
      </div>}

      {!compact && onSelect && data.lines.length > 0 && (
        <div aria-label="Involved circuits" className="flex flex-wrap gap-1 border-t px-3 py-2">
          {data.lines.map((line) => (
            <Button key={line.id} size="xs" variant={line.id === selected ? 'secondary' : 'ghost'} aria-pressed={line.id === selected}
              onClick={() => onSelect(line.id === selected ? undefined : line.id)}>
              <span aria-hidden="true" className="h-0.5 w-2.5" style={{ background: stateTone[line.state].colour }} />{line.label}
            </Button>
          ))}
        </div>
      )}

      {!compact && info && (
        <p role="status" className="border-t px-3 py-2 text-ui text-muted-foreground">
          <strong className="font-semibold text-foreground">{info.label}</strong>
          {info.state !== 'endpoint' && <span className={cn('ml-2', stateTone[info.state].text)}>{stateTone[info.state].label}</span>}
          <span className="block">{info.note}</span>
          {'disputed' in info && info.disputed && <span className="block text-iq-conflict">{info.disputed}</span>}
        </p>
      )}
    </div>
  );
}
