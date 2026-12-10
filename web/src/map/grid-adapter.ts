import type { LonLatBox, Pt } from './map-camera';
import type { MapContent, MapLegendEntry, MapLine, MapMarker, MapViews } from './map-view';

type GridPoint = {
  geometry: { type: 'Point'; coordinates: Pt };
  properties: { country: string; uid: string; id: string; display_name: string; node_kind: string;
    station: string; municipality: string | null; kv: number };
};
type GridLine = {
  geometry: { type: 'LineString'; coordinates: Pt[] };
  properties: { uid: string; from: string; to: string; length_km: number };
};
type GridGeometry = { features: (GridPoint | GridLine)[] };
type Station = Omit<MapMarker, 'onSelect'> & { station: string; municipality: string | null; voltage: number };

export const bounds: LonLatBox = [2.5, 6.45, 49.45, 51.55];
export const views: MapViews = { overview: bounds, detail: [3.95, 4.65, 50.63, 51.08] };
export const legend: MapLegendEntry[] = [
  { label: 'Station · status unreported', status: 'unknown', swatch: 'marker' },
  { label: 'Connection · status unreported', status: 'unknown', swatch: 'line' },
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
      secondaryLabel: node_kind, status: 'unknown', station, municipality, voltage: kv });
    if (municipality && !places.has(municipality)) places.set(municipality, geometry.coordinates);
  }

  const lines = features.flatMap((feature): MapLine[] => {
    if (feature.geometry.type !== 'LineString') return [];
    const { properties: { uid, from, to, length_km }, geometry: { coordinates } } = feature as GridLine;
    if (!stationIds.has(from) || !stationIds.has(to) || !coordinates.every(within)) return [];
    return [{ id: uid, coordinates, status: 'unknown', tag: length_km > 0 ? `${length_km.toFixed(1)} km` : undefined }];
  });
  const labels = Array.from(places, ([text, position]): MapContent['labels'][number] => ({
    id: text, text, position, size: 'medium',
  }));
  return { stations, lines, labels, areas: [] };
}
