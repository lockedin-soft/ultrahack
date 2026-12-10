import { createElement, type ReactNode } from 'react';
import { PauseIcon, WrenchIcon } from 'lucide-react';
import type { LonLatBox, Pt } from './map-camera';
import type { MapContent, MapLine, MapMarker, MapStatus, MapViews } from './map-view';

export type AssetState = 'out' | 'atRisk' | 'restored' | 'planned' | 'underControl';

type GridPoint = {
  geometry: { type: 'Point'; coordinates: Pt };
  properties: { country: string; uid: string; id: string; display_name: string; node_kind: string;
    station: string; municipality: string | null; kv: number; region?: string };
};
type GridLine = {
  geometry: { type: 'LineString'; coordinates: Pt[] };
  properties: { uid: string; from: string; to: string; length_km: number; kv: number;
    circuit_id?: string; circuit_group?: string; from_name?: string; to_name?: string };
};
type GridGeometry = { features: (GridPoint | GridLine)[] };
type Station = Omit<MapMarker, 'onSelect'> & {
  subjectRef: string; station: string; municipality: string | null; voltage: number; region?: string;
};
type GridConnection = Omit<MapLine, 'status'> & { voltage: number; circuit?: string; fromName?: string; toName?: string };

export const bounds: LonLatBox = [2.5, 6.45, 49.45, 51.55];
export const views: MapViews = { overview: bounds, detail: [3.95, 4.65, 50.63, 51.08] };

/* The "Map colours and highlighting" doc: one colour per state, a glyph so that colour is never the only cue,
   voltage as thickness, and the normal grid as a quiet background. */
/* `glyph` marks stations and the legend; `tag` is its text form for line tags. */
type MapAssetState = AssetState | 'normal';
export const stateLook: Record<MapAssetState, { status: MapStatus; glyph: ReactNode; tag: string; label: string; dash?: string }> = {
  out: { status: 'alarm', glyph: '×', tag: '×', label: 'Out, active' },
  atRisk: { status: 'warning', glyph: '!', tag: '!', label: 'At risk' },
  restored: { status: 'normal', glyph: '✓', tag: '✓', label: 'Restored (first hour)' },
  planned: { status: 'info', glyph: createElement(WrenchIcon), tag: 'planned', label: 'Planned outage' },
  underControl: { status: 'unknown', glyph: createElement(PauseIcon), tag: '‖', label: 'Out, under control', dash: '6 4' },
  normal: { status: 'normal', glyph: '✓', tag: '✓', label: 'In service' },
};
const INVOLVED_EXTRA = 2;
const PARALLEL_GAP = 5;

function voltageWidth(kv: number) {
  if (kv >= 380) return 4;
  if (kv >= 220) return 3;
  if (kv >= 150) return 2;
  return 1.5;
}

export function adaptGrid({ features }: GridGeometry) {
  function within([lng, lat]: Pt) {
    return lng >= bounds[0] && lng <= bounds[1] && lat >= bounds[2] && lat <= bounds[3];
  }
  const stationIds = new Set<string>();
  const places = new globalThis.Map<string, Pt>();
  const stations: Station[] = [];
  for (const feature of features) {
    if (feature.geometry.type !== 'Point') continue;
    const { properties, geometry } = feature as GridPoint;
    if (properties.country !== 'BE' || !within(geometry.coordinates)) continue;
    const { id, uid, display_name, municipality, station, node_kind, kv, region } = properties;
    stationIds.add(id);
    stations.push({ id: uid, position: geometry.coordinates, label: display_name,
      subjectRef: `station:${id}`, secondaryLabel: node_kind, status: 'unknown', station, municipality, voltage: kv, region });
    if (municipality && !places.has(municipality)) places.set(municipality, geometry.coordinates);
  }

  const grid = features.flatMap((feature): GridLine[] => {
    if (feature.geometry.type !== 'LineString') return [];
    const line = feature as GridLine;
    const { from, to } = line.properties;
    return stationIds.has(from) && stationIds.has(to) && line.geometry.coordinates.every(within) ? [line] : [];
  });
  // Parallel circuits of one group between the same two stations are drawn side by side.
  const corridors = new globalThis.Map<string, string[]>();
  for (const { properties: { uid, from, to, circuit_group } } of grid) {
    if (!circuit_group) continue;
    const key = `${circuit_group}|${[from, to].sort().join('|')}`;
    corridors.set(key, [...corridors.get(key) ?? [], uid]);
  }
  const offsets = new globalThis.Map<string, number>();
  for (const uids of corridors.values()) {
    uids.forEach((uid, i) => offsets.set(uid, (i - (uids.length - 1) / 2) * PARALLEL_GAP));
  }
  const connections = grid.map(({ properties: { uid, kv, circuit_id, from_name, to_name }, geometry: { coordinates } }): GridConnection => (
    { id: uid, coordinates, voltage: kv, circuit: circuit_id, fromName: from_name, toName: to_name, offset: offsets.get(uid) }));

  const labels = Array.from(places, ([text, position]): MapContent['labels'][number] => ({
    id: text, text, position, size: 'medium',
  }));
  return { stations, connections, labels };
}

export type GridData = ReturnType<typeof adaptGrid>;
export function minutes(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function incidentLines(connections: GridConnection[],
  situation: ReadonlyMap<string, { state: MapAssetState; label: string }>, selectedCircuit?: string): MapLine[] {
  const lines = connections.map(({ voltage, circuit, id, coordinates, offset }): MapLine => {
    const line = { id, coordinates, offset };
    const asset = situation.get(line.id);
    const width = voltageWidth(voltage) + (selectedCircuit && circuit === selectedCircuit ? INVOLVED_EXTRA : 0);
    if (!asset) return { ...line, status: 'unknown', width, muted: true };
    const look = stateLook[asset.state];
    const involved = asset.state === 'out' || asset.state === 'atRisk' || asset.state === 'restored';
    return { ...line, status: look.status, dash: look.dash, width: width + (involved ? INVOLVED_EXTRA : 0),
      tag: [`${look.tag} ${circuit ?? id}`, asset.label].join(' · ') };
  });
  // Involved lines are drawn last, on top of the background grid.
  return [...lines.filter(({ muted }) => muted), ...lines.filter(({ muted }) => !muted)];
}
