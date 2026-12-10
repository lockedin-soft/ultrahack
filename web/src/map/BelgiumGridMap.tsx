import { useMemo, type ReactNode } from 'react';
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
const tilesUrl = __HAS_MAP_TILES__ ? `${import.meta.env.BASE_URL}tiles/ultrahack.pmtiles` : undefined;

export function BelgiumGridMap({ scenario, minute, selectedId, selectedCircuit, onSelect, onDetails, children }: {
  scenario: (typeof gridScenarios)[number];
  minute: number;
  selectedId?: string;
  selectedCircuit?: string;
  onSelect: (id: string | undefined) => void;
  onDetails?: (id: string) => void;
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
          <>
            {[station.station, station.municipality, `${station.voltage} kV`].filter(Boolean).join(' · ')}
            {stationState && (
              <span className="mt-1.5 grid gap-0.5">
                <span className="font-medium text-foreground">
                  {stateLook[stationState.state].tag} {stateLook[stationState.state].label} since {stationState.since}
                </span>
                <span>{stationState.change.note}</span>
                <span className="text-2xs wrap-anywhere text-muted-foreground">{stationState.change.source}</span>
              </span>
            )}
            <AssetFacts scenario={scenario} subjectRef={station.subjectRef} minute={minute} />
          </>
        ),
        actions: onDetails ? [{ label: 'View details', onClick: () => onDetails(station.id) }] : [],
      }}
      onClose={() => onSelect(undefined)}>
      {children}
    </InteractiveMap>
  );
}
