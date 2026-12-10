/*
  Map data for an incident: the assets of its scenario at one moment, projected to a flat drawing plane,
  with the high-voltage grid around them as a quiet background.
*/
import type { GridData } from '@/map/grid-adapter';
import type { AssetState as FixtureAssetState } from '@/map/incident-timeline';
import type { ReportedAsset } from '@/map/reported-assets';
import { reportTime } from '@/map/winter-storm-facts';

export type Point = readonly [number, number];
type AssetState = FixtureAssetState | ReportedAsset['state'];
export type IncidentMapLine = { id: string; label: string; points: readonly Point[]; state: AssetState; note: string; disputed?: string };
/** endpoint: a station that is not involved itself, labelled because an involved line ends there. */
export type IncidentMapStation = { id: string; label: string; point: Point; state: AssetState | 'endpoint'; note: string };
export type IncidentMapData = {
  lines: readonly IncidentMapLine[];
  stations: readonly IncidentMapStation[];
  /** The grid at 220 kV and above, not involved. */
  background: readonly (readonly Point[])[];
  /** The area that holds every involved asset: [minX, minY, maxX, maxY]. */
  focus: readonly [number, number, number, number];
};

/* A plane in which 1 unit is about 1 km at Belgian latitudes. y grows to the south, as on screen. */
const project = ([lon, lat]: readonly [number, number]): Point => [
  Math.round((lon - 2.5) * 70.4 * 10) / 10,
  Math.round((51.55 - lat) * 111.2 * 10) / 10,
];

const ORDER: Record<AssetState, number> = { normal: 0, underControl: 1, planned: 2, restored: 3, atRisk: 4, out: 5 };

/**
 * `include` holds the incident's geometry IDs. The full crisis map uses every reported asset.
 */
export function incidentMapData(grid: GridData, situation: ReadonlyMap<string, ReportedAsset>, include?: ReadonlySet<string>): IncidentMapData {
  const connections = new Map(grid.connections.map((line) => [line.id, line]));
  const stationsById = new Map(grid.stations.map((station) => [station.id, station]));
  const lines: IncidentMapLine[] = [];
  const stations: IncidentMapStation[] = [];
  for (const [id, { label, state, observedAt }] of situation) {
    if (include && !include.has(id)) continue;
    const note = `${label} · Observed ${reportTime(observedAt)}`;
    const line = connections.get(id);
    if (line) {
      lines.push({ id, label: line.circuit ?? id, points: line.coordinates.map(project), state, note });
      continue;
    }
    const station = stationsById.get(id);
    if (station) stations.push({ id, label: station.label.replace(/ \d+ kV$/, ''), point: project(station.position), state, note });
  }
  lines.sort((a, b) => ORDER[a.state] - ORDER[b.state]);

  const points = include ? [...include].flatMap((id) => {
    const coordinates = connections.get(id)?.coordinates;
    const station = stationsById.get(id);
    return coordinates?.map(project) ?? (station ? [project(station.position)] : []);
  }) : [...lines.flatMap(({ points: p }) => p), ...stations.map(({ point }) => point)];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const focus = points.length
    ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const
    : [0, 0, 280, 235] as const;

  const involved = new Set([...lines.map(({ id }) => id), ...stations.map(({ id }) => id)]);
  const background = grid.connections
    .filter(({ id, voltage }) => voltage >= 220 && !involved.has(id))
    .map(({ coordinates }) => coordinates.map(project));

  // Stations at both ends of an involved line are labelled too, so a line never floats without a name.
  const named = new Set(stations.map(({ label }) => label));
  for (const line of lines) {
    for (const end of [line.points[0], line.points.at(-1)]) {
      if (!end) continue;
      const near = grid.stations.find(({ position }) => {
        const [x, y] = project(position);
        return Math.abs(x - end[0]) < 1.5 && Math.abs(y - end[1]) < 1.5;
      });
      const label = near?.label.replace(/ \d+ kV$/, '');
      if (near && label && !named.has(label)) {
        named.add(label);
        stations.push({ id: `end-${near.id}`, label, point: end, state: 'endpoint', note: `End station of ${line.label}` });
      }
    }
  }

  return { lines, stations, background, focus };
}
