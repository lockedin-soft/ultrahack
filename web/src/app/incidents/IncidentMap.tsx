import { useLayoutEffect, useRef } from 'react';
import { CompassIcon, MapPinIcon } from 'lucide-react';
import grid from './data/mock-grid.json';

type Station = (typeof grid.stations)[number];
const stationsById = new Map(grid.stations.map((station) => [station.id, station]));

function getArea(assetIds: string[]) {
  const affected = new Set(assetIds);
  const primary = grid.circuits.filter((line) => affected.has(`circuit:${line.id}`));
  const focusIds = new Set([
    ...assetIds.filter((id) => id.startsWith('station:')).map((id) => id.slice('station:'.length)),
    ...primary.flatMap(({ from, to }) => [from, to]),
  ]);
  const context = grid.circuits.filter((line) => (
    !affected.has(`circuit:${line.id}`) && (focusIds.has(line.from) || focusIds.has(line.to))
  ));
  const lines = [...context, ...primary];
  const stations = [...new Set([...focusIds, ...lines.flatMap(({ from, to }) => [from, to])])]
    .map((id) => stationsById.get(id))
    .filter((station): station is Station => station !== undefined);
  return { affected, lines, primary, stations, focus: stations.filter(({ id }) => focusIds.has(id)) };
}

function drawMap(canvas: HTMLCanvasElement, { affected, lines, stations, focus }: ReturnType<typeof getArea>) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !focus.length) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;

  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const theme = getComputedStyle(canvas);
  const token = (name: string) => theme.getPropertyValue(name).trim();
  const spacing = parseFloat(theme.fontSize);
  const lons = focus.map(({ lon }) => lon);
  const lats = focus.map(({ lat }) => lat);
  const centerLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const longitudeFactor = Math.cos(centerLat * Math.PI / 180);
  const scale = Math.min(
    width * 0.58 / Math.max(0.13, (Math.max(...lons) - Math.min(...lons)) * longitudeFactor),
    height * 0.58 / Math.max(0.13, Math.max(...lats) - Math.min(...lats)),
  );
  const points = new Map(stations.map(({ id, lon, lat }) => [
    id, { x: width / 2 + (lon - centerLon) * longitudeFactor * scale, y: height / 2 - (lat - centerLat) * scale },
  ]));

  const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  ctx.strokeStyle = token('--border');
  for (let x = width / 2 % (spacing * 3); x < width; x += spacing * 3) drawLine(x, 0, x, height);
  for (let y = height / 2 % (spacing * 3); y < height; y += spacing * 3) drawLine(0, y, width, y);

  for (const line of lines) {
    const start = points.get(line.from);
    const end = points.get(line.to);
    if (!start || !end) continue;
    const highlighted = affected.has(`circuit:${line.id}`);
    ctx.strokeStyle = token(highlighted ? '--primary' : '--map-boundary');
    ctx.lineWidth = highlighted ? 3 : 1;
    drawLine(start.x, start.y, end.x, end.y);
  }

  for (const [id, point] of points) {
    const highlighted = affected.has(`station:${id}`);
    const size = highlighted ? spacing / 2 : spacing / 4;
    ctx.fillStyle = token(highlighted ? '--primary' : '--text-faint');
    ctx.fillRect(point.x - size / 2, point.y - size / 2, size, size);
    if (highlighted) {
      ctx.strokeStyle = token('--primary');
      ctx.lineWidth = 1;
      ctx.strokeRect(point.x - spacing / 2, point.y - spacing / 2, spacing, spacing);
    }
  }

  ctx.font = `${token('--text-xs')} ${token('--font-sans')}`;
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 4;
  ctx.strokeStyle = token('--background');
  const focused = new Set(focus.map(({ id }) => id));
  const labels: { x: number; y: number; width: number }[] = [];
  for (const station of [...focus, ...stations.filter(({ id }) => !focused.has(id))]) {
    const point = points.get(station.id);
    if (!point || point.x < spacing || point.x > width - spacing || point.y < spacing * 2 || point.y > height - spacing * 3) continue;
    const labelWidth = ctx.measureText(station.name).width;
    const x = Math.max(spacing, Math.min(point.x - labelWidth / 2, width - labelWidth - spacing));
    const y = point.y - spacing / 2;
    if (labels.some((label) => Math.abs(label.y - y) < spacing && x < label.x + label.width + spacing / 2 && label.x < x + labelWidth + spacing / 2)) {
      continue;
    }
    labels.push({ x, y, width: labelWidth });
    ctx.fillStyle = token(focused.has(station.id) ? '--foreground' : '--text-tertiary');
    ctx.strokeText(station.name, x, y);
    ctx.fillText(station.name, x, y);
  }
}

export function IncidentMap({ assetIds, location }: { assetIds: string[]; location: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = getArea(assetIds);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => drawMap(element, getArea(assetIds));
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [assetIds]);

  if (!area.focus.length) return <p className="text-sm text-text-tertiary">No mapped grid assets are linked to this incident.</p>;

  const assetNames = [
    ...area.focus.filter(({ id }) => area.affected.has(`station:${id}`)).map(({ name }) => name),
    ...area.primary.map(({ name }) => `Circuit ${name}`),
  ];

  return (
    <figure className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-lg border bg-background">
        <canvas ref={canvas} aria-hidden="true" className="block h-64 w-full narrow:h-76" />
        <span className="absolute top-3 right-3 flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs text-text-tertiary">
          <CompassIcon aria-hidden="true" className="size-4" /> N
        </span>
        <span className="absolute bottom-3 left-3 right-3 flex w-fit max-w-full items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs text-text-secondary">
          <MapPinIcon aria-hidden="true" className="size-3 text-primary" /> {location}
        </span>
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-text-tertiary">
        <span className="flex items-center gap-2 text-text-secondary">
          <span aria-hidden="true" className="h-1 w-4 bg-primary" /> Affected: {assetNames.join(', ')}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-1 w-4 bg-line-strong" /> Nearby grid
        </span>
      </figcaption>
    </figure>
  );
}
