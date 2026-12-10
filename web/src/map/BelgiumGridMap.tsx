import { useMemo, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { AssetFacts } from './AssetFacts';
import { InteractiveMap } from './InteractiveMap';
import { bounds, incidentLines, legend, situationAt, stateLook, views, type GridData } from './grid-adapter';

declare const __HAS_MAP_TILES__: boolean;
declare const __BELGIUM_MAP_DATA__: GridData;
const { stations, connections, labels } = __BELGIUM_MAP_DATA__;
export const gridScenarios = __BELGIUM_MAP_DATA__.scenarios;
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
} as const;

export function BelgiumGridMap({ scenario, minute, selectedId, selectedCircuit, onSelect, children }: {
  scenario: (typeof gridScenarios)[number];
  minute: number;
  selectedId?: string;
  selectedCircuit?: string;
  onSelect: (id: string | undefined) => void;
  children?: ReactNode;
}) {
  const station = selectedId ? stationsById.get(selectedId) : undefined;
  const situation = useMemo(() => situationAt(scenario, minute), [scenario, minute]);
  const lines = useMemo(() => incidentLines(connections, situation, selectedCircuit), [situation, selectedCircuit]);
  const stationState = station && situation.get(station.id);

  return (
    <InteractiveMap bounds={bounds} views={views} tilesUrl={tilesUrl} fallbackBasemap={fallbackBasemap}
      labels={labels} lines={lines} areas={[]} legend={legend}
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
                    {stateLook[stationState.state].label}
                  </Badge>
                  <span className="text-xs text-text-secondary tabular-nums">Since {stationState.since}</span>
                </div>
                <p>{stationState.change.note}</p>
              </>
            )}
            <AssetFacts key={`${scenario.id}:${station.id}`} scenario={scenario} subjectRef={station.subjectRef} minute={minute} />
          </div>
        ),
      }}
      onClose={() => onSelect(undefined)}>
      {children}
    </InteractiveMap>
  );
}
