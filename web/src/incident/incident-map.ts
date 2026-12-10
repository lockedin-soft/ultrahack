/*
  Map data for an incident: the assets of its scenario at one moment, projected to a flat drawing plane,
  with the high-voltage grid around them as a quiet background.
*/
import type { GridData } from '@/map/grid-adapter';
import type { ReportedAsset } from '@/map/reported-assets';
import { reportTime } from '@/map/winter-storm-facts';
import type { StateKey } from './model';

export type Point = readonly [number, number];
type CountryOutline = readonly (readonly Point[])[];
declare const __BELGIUM_BASEMAP__: { belgium: CountryOutline; neighbours: readonly CountryOutline[] };
export type IncidentMapLine = { id: string; label: string; points: readonly Point[]; state: StateKey; note: string; disputed?: string };
/** endpoint: a station that is not involved itself, labelled because an involved line ends there. */
export type IncidentMapStation = { id: string; label: string; point: Point; state: StateKey | 'endpoint'; note: string };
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

function extent(points: readonly Point[]): IncidentMapData['focus'] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const projectOutline = (outline: CountryOutline) => outline.map((ring) => ring.map(project));
const outline = projectOutline(__BELGIUM_BASEMAP__.belgium);
const countryLabels: readonly (readonly [string, Point])[] = [
  ['Netherlands', [4.9, 51.87]],
  ['France', [3.8, 49.78]],
  ['Germany', [6.65, 50.62]],
  ['Luxembourg', [6.11, 49.67]],
];
const majorCities: readonly (readonly [string, Point])[] = [
  ['Brussels', [4.3517, 50.8503]],
  ['Antwerp', [4.4025, 51.2194]],
  ['Ghent', [3.7174, 51.0543]],
  ['Liège', [5.5797, 50.6326]],
  ['Charleroi', [4.4446, 50.4108]],
  ['Brugge', [3.2247, 51.2093]],
  ['Namur', [4.8675, 50.4674]],
  ['Leuven', [4.7009, 50.8798]],
  ['Hasselt', [5.3325, 50.9307]],
  ['Mons', [3.9523, 50.4542]],
];

export const belgiumOverview = {
  outline,
  neighbouringLand: __BELGIUM_BASEMAP__.neighbours.map(projectOutline),
  focus: extent([project([1.98, 52.15]), project([7.48, 48.99])]),
  countries: countryLabels.map(([label, coordinates]) => ({ label, point: project(coordinates) })),
  cities: majorCities.map(([label, coordinates]) => ({ label, point: project(coordinates) })),
};

const ORDER: Record<StateKey, number> = { unknown: 0, normal: 1, underControl: 2, planned: 3, restored: 4, atRisk: 5, out: 6 };

/** Draw the requested assets, using a reported status wherever one is available. */
export function incidentMapData(grid: GridData, situation: ReadonlyMap<string, ReportedAsset>, include: ReadonlySet<string>): IncidentMapData {
  const connections = new Map(grid.connections.map((line) => [line.id, line]));
  const stationsById = new Map(grid.stations.map((station) => [station.id, station]));
  const lines: IncidentMapLine[] = [];
  const stations: IncidentMapStation[] = [];
  for (const id of include) {
    const report = situation.get(id);
    const state = report?.state ?? 'unknown';
    const note = report ? `${report.label} · Observed ${reportTime(report.observedAt)}` : 'No asset status reported';
    const line = connections.get(id);
    if (line) {
      lines.push({ id, label: line.circuit ?? id, points: line.coordinates.map(project), state, note });
      continue;
    }
    const station = stationsById.get(id);
    if (station) stations.push({ id, label: station.label.replace(/ \d+ kV$/, ''), point: project(station.position), state, note });
  }
  lines.sort((a, b) => ORDER[a.state] - ORDER[b.state]);

  const points = [...lines.flatMap(({ points: p }) => p), ...stations.map(({ point }) => point)];
  const focus = points.length ? extent(points) : extent(outline.flat());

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
