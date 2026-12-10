/*
  Map data for an incident: the assets of its scenario at one moment, projected to a flat drawing plane,
  with the high-voltage grid around them as a quiet background.
*/
import type { GridData } from '@/map/grid-adapter';
import { situationAt } from '@/map/grid-adapter';
import type { AssetState } from '@/map/incident-timeline';

export type Point = readonly [number, number];
export type IncidentMapLine = { id: string; label: string; points: readonly Point[]; state: AssetState; note: string; disputed?: string };
/** endpoint: a station that is not involved itself, labelled because an involved line ends there. */
export type IncidentMapStation = { id: string; label: string; point: Point; state: AssetState | 'endpoint'; note: string };
export type IncidentMapData = {
  lines: readonly IncidentMapLine[];
  stations: readonly IncidentMapStation[];
  boundaries?: readonly (readonly Point[])[];
  /** The grid at 220 kV and above, not involved. */
  background: readonly (readonly Point[])[];
  /** The area that holds every involved asset: [minX, minY, maxX, maxY]. */
  focus: readonly [number, number, number, number];
};

/* A plane in which 1 unit is about 1 km at Belgian latitudes. y grows to the south, as on screen. */
export const projectGridPoint = ([lon, lat]: readonly [number, number]): Point => [
  Math.round((lon - 2.5) * 70.4 * 10) / 10,
  Math.round((51.55 - lat) * 111.2 * 10) / 10,
];

const ORDER: Record<AssetState, number> = { underControl: 0, planned: 1, restored: 2, atRisk: 3, out: 4 };

/**
 * `include` names the incident's assets by circuit ID ("220.142") or station name ("Bastogne 220 kV").
 * Without it the map holds every asset of the scenario: the picture of the whole crisis.
 */
export function incidentMapData(grid: GridData, scenarioId: string, minute: number, include: readonly string[] = []): IncidentMapData {
  const scenario = grid.scenarios.find(({ id }) => id === scenarioId);
  if (!scenario) throw new Error(`No map scenario ${scenarioId}`);
  const situation = situationAt(scenario, minute);
  // Restored assets drop back to the background grid after an hour on the live map. Here they stay, so the picture shows the whole incident.
  for (const asset of scenario.assets) {
    if (situation.has(asset.id)) continue;
    const change = asset.changes.filter(({ at }) => {
      const [h, m] = at.split(':').map(Number);
      return h * 60 + m <= minute;
    }).at(-1);
    if (change) situation.set(asset.id, { name: asset.name, state: change.state, since: change.at, change });
  }

  const connections = new Map(grid.connections.map((line) => [line.id, line]));
  const stationsById = new Map(grid.stations.map((station) => [station.id, station]));
  const lines: IncidentMapLine[] = [];
  const stations: IncidentMapStation[] = [];
  const wanted = (name: string) => !include.length || include.some((ref) => name === ref || name.startsWith(`${ref} `));
  for (const [id, { name, state, change }] of situation) {
    if (!wanted(name)) continue;
    const line = connections.get(id);
    if (line) {
      lines.push({ id, label: name.split(' ')[0], points: line.coordinates.map(projectGridPoint), state, note: change.note, disputed: change.disputed });
      continue;
    }
    const station = stationsById.get(id);
    if (station) stations.push({ id, label: station.label.replace(/ \d+ kV$/, ''), point: projectGridPoint(station.position), state, note: change.note });
  }
  lines.sort((a, b) => ORDER[a.state] - ORDER[b.state]);

  const points = [...lines.flatMap(({ points: p }) => p), ...stations.map(({ point }) => point)];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const focus = points.length
    ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const
    : [0, 0, 280, 235] as const;

  const involved = new Set([...lines.map(({ id }) => id), ...stations.map(({ id }) => id)]);
  const background = grid.connections
    .filter(({ id, voltage }) => voltage >= 220 && !involved.has(id))
    .map(({ coordinates }) => coordinates.map(projectGridPoint));

  // Stations at both ends of an involved line are labelled too, so a line never floats without a name.
  const named = new Set(stations.map(({ label }) => label));
  for (const line of lines) {
    for (const end of [line.points[0], line.points.at(-1)]) {
      if (!end) continue;
      const near = grid.stations.find(({ position }) => {
        const [x, y] = projectGridPoint(position);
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
