import { useMemo, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { AssetFacts } from './AssetFacts';
import { InteractiveMap } from './InteractiveMap';
import { bounds, incidentLines, stateLook, views, type GridData } from './grid-adapter';
import type { MapLegendEntry } from './map-view';
import { reportedStatuses, type ReportedAsset } from './reported-assets';
import type { useWinterStormFacts } from './use-winter-storm-facts';
import { reportTime } from './winter-storm-facts';

declare const __HAS_MAP_TILES__: boolean;
declare const __BELGIUM_MAP_DATA__: GridData;
const { stations, connections, labels } = __BELGIUM_MAP_DATA__;
const stationsById = new Map(stations.map((station) => [station.id, station]));
const fallbackBasemap = {
  url: `${import.meta.env.BASE_URL}belgium-basemap.geojson`,
  attribution: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>,
};
const configuredTilesUrl = import.meta.env.VITE_MAP_TILES_URL?.trim();
const tilesUrl = configuredTilesUrl
  ? new URL(configuredTilesUrl, new URL(import.meta.env.BASE_URL, document.baseURI)).href
  : __HAS_MAP_TILES__ ? `${import.meta.env.BASE_URL}tiles/ultrahack.pmtiles` : undefined;

const statusBadge = {
  out: 'out',
  atRisk: 'degraded',
  restored: 'normal',
  planned: 'outline',
  underControl: 'out',
  normal: 'normal',
} as const;

const reportedLegend: MapLegendEntry[] = [
  ...Array.from(reportedStatuses.values(), ({ state, label }): MapLegendEntry => ({
    label, status: stateLook[state].status, swatch: 'line', glyph: stateLook[state].glyph,
  })),
  { label: 'Line · no reported status', status: 'unknown', swatch: 'line', muted: true },
  { label: 'Station · no reported status', status: 'unknown', swatch: 'marker' },
];

export function BelgiumGridMap({ backend, selectedId, selectedCircuit, onSelect, children }: {
  backend: ReturnType<typeof useWinterStormFacts> & { assets: ReadonlyMap<string, ReportedAsset> };
  selectedId?: string;
  selectedCircuit?: string;
  onSelect: (id: string | undefined) => void;
  children?: ReactNode;
}) {
  const station = selectedId ? stationsById.get(selectedId) : undefined;
  const situation = backend.assets;
  const lines = useMemo(() => incidentLines(connections, situation, selectedCircuit), [situation, selectedCircuit]);
  const stationState = station && situation.get(station.id);
  return (
    <InteractiveMap bounds={bounds} views={views} tilesUrl={tilesUrl} fallbackBasemap={fallbackBasemap}
      labels={labels} lines={lines} areas={[]} legend={reportedLegend}
      markers={stations.map((item) => {
        const state = situation.get(item.id)?.state;
        return { ...item, status: state ? stateLook[state].status : item.status, icon: state && stateLook[state].glyph,
          onSelect: () => onSelect(item.id) };
      })}
      selected={station && {
        id: station.id,
        title: station.label,
        details: (
          <div className="grid gap-2">
            <p className="text-xs text-text-secondary">
              {[station.station, station.municipality, `${station.voltage} kV`].filter(Boolean).join(' · ')}
            </p>
            {stationState && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <Badge variant={statusBadge[stationState.state]} shape="square" weight="strong">
                    {stationState.label}
                  </Badge>
                  <span className="text-xs text-text-secondary tabular-nums">
                    Observed {reportTime(stationState.observedAt)}
                  </span>
                </div>
              </>
            )}
            <AssetFacts key={station.id} subjectRef={station.subjectRef} snapshot={backend.snapshot} failed={backend.failed} />
          </div>
        ),
      }}
      onClose={() => onSelect(undefined)}>
      {children}
    </InteractiveMap>
  );
}
