import { useEffect, useRef, useState } from 'react';
import { cssToken } from '@/map/css';
import type { GridData } from '@/map/grid-adapter';
import type { Pt } from '@/map/map-camera';
import type { WallAsset, WallState } from './snapshot';

type Basemap = { features: { geometry: { type: 'Polygon'; coordinates: Pt[][] } }[] };
type Highlight = 'Out' | 'N-0' | 'Earthed';

const voltages = new Set([150, 220, 380]);
const styles = {
  Out: { color: '--op-out', dash: [] },
  'N-0': { color: '--op-degraded', dash: [6, 4] },
  Earthed: { color: '--op-info', dash: [2, 4] },
} satisfies Record<Highlight, { color: string; dash: number[] }>;

function isHighlight(state: WallState | undefined): state is Highlight {
  return state === 'Out' || state === 'N-0' || state === 'Earthed';
}

export function WallMap({ grid, assets }: { grid: GridData; assets: readonly WallAsset[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [basemap, setBasemap] = useState<Basemap>();
  const [missingBasemap, setMissingBasemap] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}belgium-basemap.geojson`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Basemap unavailable');
        return response.json() as Promise<Basemap>;
      })
      .then(setBasemap)
      .catch(() => { if (!controller.signal.aborted) setMissingBasemap(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const node = canvas.current;
    const context = node?.getContext('2d');
    if (!node || !context) return;
    const states = new Map(assets.map(({ id, state }) => [id, state]));
    const lines = grid.connections.filter(({ voltage }) => voltages.has(voltage));
    const stations = grid.stations.filter(({ voltage }) => voltages.has(voltage));
    const water = cssToken('--map-water');
    const land = cssToken('--map-land');
    const boundary = cssToken('--map-boundary');
    const gridColor = cssToken('--map-road-highway');

    function draw(node: HTMLCanvasElement, pen: CanvasRenderingContext2D) {
      const { width, height } = node.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      node.width = Math.round(width * ratio);
      node.height = Math.round(height * ratio);
      pen.scale(ratio, ratio);
      pen.fillStyle = water;
      pen.fillRect(0, 0, width, height);

      // Fit Belgium in a local equirectangular projection with equal ground scale on both axes.
      const scale = Math.min(width / 4.12, height / (2.24 / 0.63));
      const project = ([lon, lat]: Pt): Pt => [width / 2 + (lon - 4.47) * scale, height / 2 + (50.5 - lat) * scale / 0.63];
      const trace = (points: readonly Pt[], offset: Pt = [0, 0]) => {
        points.forEach((point, index) => {
          const [x, y] = project(point);
          if (index === 0) pen.moveTo(x + offset[0], y + offset[1]);
          else pen.lineTo(x + offset[0], y + offset[1]);
        });
      };
      for (const { geometry } of basemap?.features ?? []) {
        pen.beginPath();
        for (const ring of geometry.coordinates) {
          trace(ring);
          pen.closePath();
        }
        pen.fillStyle = land;
        pen.fill('evenodd');
        pen.strokeStyle = boundary;
        pen.lineWidth = 1;
        pen.stroke();
      }

      pen.lineCap = 'round';
      pen.lineJoin = 'round';
      for (const highlight of [false, true]) {
        for (const { id, voltage, coordinates, offset } of lines) {
          const state = states.get(id);
          const style = isHighlight(state) ? styles[state] : undefined;
          if (Boolean(style) !== highlight) continue;
          const [x, y] = project(coordinates[0]);
          const [endX, endY] = project(coordinates[coordinates.length - 1]);
          const length = Math.hypot(endX - x, endY - y) || 1;
          const separation = (offset ?? 0) / 2;
          pen.beginPath();
          trace(coordinates, [(y - endY) * separation / length, (endX - x) * separation / length]);
          pen.strokeStyle = style ? cssToken(style.color) : gridColor;
          pen.lineWidth = (voltage === 380 ? 1.5 : voltage === 220 ? 1 : 0.65) + (style ? 2 : 0);
          pen.setLineDash(style?.dash ?? []);
          pen.stroke();
        }
      }

      pen.setLineDash([]);
      for (const highlight of [false, true]) {
        for (const { id, label, position } of stations) {
          const state = states.get(id);
          const style = isHighlight(state) ? styles[state] : undefined;
          if (Boolean(style) !== highlight) continue;
          const [x, y] = project(position);
          pen.fillStyle = style ? cssToken(style.color) : gridColor;
          pen.beginPath();
          if (style) pen.rect(x - 3.5, y - 3.5, 7, 7);
          else pen.arc(x, y, 1.15, 0, Math.PI * 2);
          pen.fill();
          if (style) {
            pen.font = `500 ${cssToken('--text-xs')} ${getComputedStyle(node).fontFamily}`;
            pen.lineWidth = 3;
            pen.strokeStyle = water;
            pen.strokeText(label.replace(/ \d+ kV$/, ''), x + 8, y - 7);
            pen.fillStyle = cssToken('--foreground');
            pen.fillText(label.replace(/ \d+ kV$/, ''), x + 8, y - 7);
          }
        }
      }
    }

    const render = () => draw(node, context);
    const observer = new ResizeObserver(render);
    observer.observe(node);
    render();
    return () => observer.disconnect();
  }, [assets, basemap, grid]);

  return (
    <div className="relative min-h-76 flex-1 bg-background">
      <canvas ref={canvas} className="absolute inset-0 size-full" role="img"
        aria-label="Belgium transmission grid. Out, N-0 and earthed assets are highlighted and listed in the incident board." />
      <span className="absolute right-3 bottom-2 text-xs text-text-secondary">
        {missingBasemap ? 'Basemap unavailable' : 'Natural Earth'}
      </span>
    </div>
  );
}
