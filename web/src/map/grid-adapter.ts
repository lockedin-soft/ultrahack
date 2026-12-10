import { createElement, type ReactNode } from 'react';
import { PauseIcon, WrenchIcon } from 'lucide-react';
import type { LonLatBox, Pt } from './map-camera';
import type { MapContent, MapLegendEntry, MapLine, MapMarker, MapStatus, MapViews } from './map-view';
import { SCENARIOS, type AssetState, type Scenario, type StateChange } from './incident-timeline.ts';

type GridPoint = {
  geometry: { type: 'Point'; coordinates: Pt };
  properties: { country: string; uid: string; id: string; display_name: string; node_kind: string;
    station: string; municipality: string | null; kv: number };
};
type GridLine = {
  geometry: { type: 'LineString'; coordinates: Pt[] };
  properties: { uid: string; from: string; to: string; length_km: number; kv: number;
    circuit_id?: string; circuit_group?: string; from_name?: string; to_name?: string };
};
type GridGeometry = { features: (GridPoint | GridLine)[] };
type Station = Omit<MapMarker, 'onSelect'> & { subjectRef: string; station: string; municipality: string | null; voltage: number };
type GridConnection = Omit<MapLine, 'status'> & { voltage: number; circuit?: string };
type ResolvedScenario = Omit<Scenario, 'assets'> & {
  assets: { id: string; kind: 'line' | 'station'; name: string; changes: StateChange[] }[];
};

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
const RESTORED_MINUTES = 60;
const INVOLVED_EXTRA = 2;
const PARALLEL_GAP = 5;

function voltageWidth(kv: number) {
  if (kv >= 380) return 4;
  if (kv >= 220) return 3;
  if (kv >= 150) return 2;
  return 1.5;
}

export const legend: MapLegendEntry[] = [
  ...(['out', 'atRisk', 'restored', 'planned'] as const).map((state): MapLegendEntry => (
    { label: stateLook[state].label, status: stateLook[state].status, swatch: 'line', glyph: stateLook[state].glyph })),
  { label: stateLook.underControl.label, status: 'unknown', swatch: 'dash', glyph: stateLook.underControl.glyph },
  { label: 'Not involved', status: 'unknown', swatch: 'line', muted: true },
  { label: 'Station · not involved', status: 'unknown', swatch: 'marker' },
  { label: 'Two sources disagree on a fact', status: 'unknown', glyph: '?' },
];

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
    const { id, uid, display_name, municipality, station, node_kind, kv } = properties;
    stationIds.add(id);
    stations.push({ id: uid, position: geometry.coordinates, label: display_name,
      subjectRef: `station:${id}`, secondaryLabel: node_kind, status: 'unknown', station, municipality, voltage: kv });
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
  const connections = grid.map(({ properties: { uid, kv, circuit_id }, geometry: { coordinates } }): GridConnection => (
    { id: uid, coordinates, voltage: kv, circuit: circuit_id, offset: offsets.get(uid) }));

  const scenarios = SCENARIOS.map(({ assets, ...scenario }): ResolvedScenario => ({
    ...scenario,
    assets: assets.map(({ ref, changes }) => {
      if ('station' in ref) {
        const matches = stations.filter(({ label }) => label === ref.station);
        if (matches.length !== 1) throw new Error(`${scenario.id}: station ${ref.station} matches ${matches.length} grid nodes`);
        return { id: matches[0].id, kind: 'station' as const, name: ref.station, changes };
      }
      const matches = grid.filter(({ properties: p }) => p.circuit_id === ref.circuit &&
        [p.from_name, p.to_name].sort().join('|') === [ref.from, ref.to].sort().join('|'));
      if (matches.length !== 1) throw new Error(`${scenario.id}: circuit ${ref.circuit} ${ref.from} - ${ref.to} matches ${matches.length} grid lines`);
      return { id: matches[0].properties.uid, kind: 'line' as const, name: `${ref.circuit} ${ref.from.replace(/ \d+ kV$/, '')} - ${ref.to.replace(/ \d+ kV$/, '')}`, changes };
    }),
  }));

  const labels = Array.from(places, ([text, position]): MapContent['labels'][number] => ({
    id: text, text, position, size: 'medium',
  }));
  return { stations, connections, labels, scenarios };
}

export type GridData = ReturnType<typeof adaptGrid>;
export type AssetSituation = { name: string; state: AssetState; since: string; change: StateChange };

export function incidentAssetIds(scenario: GridData['scenarios'][number], references: readonly string[]) {
  return new Set(scenario.assets.filter(({ name }) => references.some((ref) => name === ref || name.startsWith(`${ref} `)))
    .map(({ id }) => id));
}

export function minutes(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** The state of every involved asset at one moment: the latest logged change, with restored assets fading back after 60 minutes. */
export function situationAt(scenario: ResolvedScenario, minute: number) {
  const situation = new globalThis.Map<string, AssetSituation>();
  for (const { id, name, changes } of scenario.assets) {
    const past = changes.filter(({ at }) => minutes(at) <= minute);
    const change = past.at(-1);
    if (!change) continue;
    if (change.state === 'restored' && minute - minutes(change.at) >= RESTORED_MINUTES) continue;
    let first = past.length - 1;
    while (first > 0 && past[first - 1].state === change.state) first--;
    situation.set(id, { name, state: change.state, since: past[first].at, change });
  }
  return situation;
}

export function incidentLines(connections: GridConnection[],
  situation: ReadonlyMap<string, { state: MapAssetState; change?: Pick<StateChange, 'label' | 'disputed'> }>, selectedCircuit?: string): MapLine[] {
  const lines = connections.map(({ voltage, circuit, ...line }): MapLine => {
    const asset = situation.get(line.id);
    const width = voltageWidth(voltage) + (selectedCircuit && circuit === selectedCircuit ? INVOLVED_EXTRA : 0);
    if (!asset) return { ...line, status: 'unknown', width, muted: true };
    const look = stateLook[asset.state];
    const label = asset.change?.label;
    const disputed = asset.change?.disputed;
    const involved = asset.state === 'out' || asset.state === 'atRisk' || asset.state === 'restored';
    return { ...line, status: look.status, dash: look.dash, width: width + (involved ? INVOLVED_EXTRA : 0),
      tag: [`${look.tag} ${circuit}`, label, disputed && '?'].filter(Boolean).join(' · ') };
  });
  // Involved lines are drawn last, on top of the background grid.
  return [...lines.filter(({ muted }) => muted), ...lines.filter(({ muted }) => !muted)];
}
