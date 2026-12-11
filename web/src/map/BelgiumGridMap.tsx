import { memo, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AssetFacts } from './AssetFacts';
import { InteractiveMap } from './InteractiveMap';
import { bounds, clock, incidentLines, stateLook, views, type GridData } from './grid-adapter';
import { statusColor, type MapLegendEntry, type MapMarker } from './map-view';
import type { Pt } from './map-camera';
import { reportedStatuses, type ReportedAsset } from './reported-assets';
import type { useWinterStormFacts } from './use-winter-storm-facts';
import { reportTime } from './winter-storm-facts';

declare const __HAS_MAP_TILES__: boolean;
declare const __BELGIUM_MAP_DATA__: GridData;
const { stations, connections, labels } = __BELGIUM_MAP_DATA__;
const stationsById = new Map(stations.map((station) => [station.id, station]));
const linesById = new Map(connections.map((line) => [line.id, line]));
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
    label, status: stateLook[state].status, swatch: stateLook[state].dash ? 'dash' : 'line', glyph: stateLook[state].glyph,
  })),
  { label: 'Line · no reported status', status: 'unknown', swatch: 'line', muted: true },
  { label: 'Station · no reported status', status: 'unknown', swatch: 'marker' },
];

const scopes = ['out', 'risk', 'grid'] as const;
type Scope = (typeof scopes)[number];
const order: Record<ReportedAsset['state'], number> = { out: 0, underControl: 1, atRisk: 2, planned: 3, normal: 4 };

function assetName(id: string) {
  const line = linesById.get(id);
  const corridor = [line?.fromName, line?.toName].filter((name): name is string => Boolean(name))
    .map((name) => name.replace(/ \d+ kV$/, '')).join(' – ');
  return stationsById.get(id)?.label ?? (corridor || line?.circuit || id);
}

const linePositions = new Map(connections.flatMap(({ id, coordinates }): [string, Pt][] => {
  if (coordinates.length < 2) return [];
  const middle = Math.floor(coordinates.length / 2);
  const a = coordinates[middle - 1], b = coordinates[middle];
  return [[id, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]];
}));

export const BelgiumGridMap = memo(function BelgiumGridMap({ backend, minute, selectedId, onSelect }: {
  backend: ReturnType<typeof useWinterStormFacts> & { assets: ReadonlyMap<string, ReportedAsset> };
  minute: number;
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
}) {
  const [scope, setScope] = useState<Scope>('out');
  const rail = useRef<HTMLElement>(null);
  const scopeControl = useRef<HTMLDivElement>(null);
  const selectedStation = selectedId ? stationsById.get(selectedId) : undefined;
  const selectedLine = selectedId ? linesById.get(selectedId) : undefined;
  const selectedStatus = selectedId ? backend.assets.get(selectedId) : undefined;
  const affected = [...backend.assets].filter(([, { state }]) => state !== 'normal').sort(([aId, a], [bId, b]) =>
    order[a.state] - order[b.state] || assetName(aId).localeCompare(assetName(bId)));
  const outages = affected.filter(([, { state }]) => state === 'out' || state === 'underControl');
  const risks = affected.filter(([, { state }]) => state === 'atRisk');
  const visible = scope === 'out' ? outages : scope === 'risk' ? risks : affected;
  const shown = new Map(scope === 'grid' ? backend.assets : visible);
  if (selectedId && selectedStatus) shown.set(selectedId, selectedStatus);
  const markers: MapMarker[] = stations
    .filter(({ id }) => scope === 'grid' || id === selectedId || shown.has(id))
    .map((station) => {
      const status = shown.get(station.id);
      const look = status && stateLook[status.state];
      return { ...station, status: look?.status ?? station.status, kind: 'station',
        icon: look?.glyph, secondaryLabel: status?.label, onSelect: () => onSelect(station.id) };
    });
  for (const [id, status] of shown) {
    const position = linePositions.get(id);
    const line = linesById.get(id);
    if (!line || !position || (status.state === 'normal' && id !== selectedId)) continue;
    const look = stateLook[status.state];
    markers.push({ id, position, label: assetName(id), secondaryLabel: [line.circuit, status.label].filter(Boolean).join(' · '),
      status: look.status, icon: look.glyph, kind: 'line', onSelect: () => onSelect(id) });
  }

  useEffect(() => { if (selectedId) rail.current?.scrollTo({ top: 0 }); }, [selectedId]);

  function closeDetails() {
    onSelect(undefined);
    scopeControl.current?.querySelector<HTMLButtonElement>('[data-state="on"]')?.focus();
  }

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] narrow:grid-cols-[--spacing(80)_minmax(0,1fr)] narrow:grid-rows-1">
      <aside ref={rail} aria-label="Grid outages and filters" className="flex min-h-0 flex-col overflow-y-auto border-b bg-card max-narrow:max-h-64 narrow:border-r narrow:border-b-0">
        <h1 className="sr-only">Grid map</h1>
        <div className="shrink-0 border-b px-4 py-4">
          <ToggleGroup ref={scopeControl} type="single" variant="selection" size="sm" spacing={1}
            className="w-full justify-start" value={scope} aria-label="Show on map"
            onValueChange={(value) => {
              const next = scopes.find((item) => item === value);
              if (next) { setScope(next); onSelect(undefined); }
            }}>
            <ToggleGroupItem value="out" className="flex-1 text-ui">Out {backend.snapshot && <span className="tabular-nums">{outages.length}</span>}</ToggleGroupItem>
            <ToggleGroupItem value="risk" className="flex-1 text-ui">At risk {backend.snapshot && <span className="tabular-nums">{risks.length}</span>}</ToggleGroupItem>
            <ToggleGroupItem value="grid" className="flex-1 text-ui">Full grid</ToggleGroupItem>
          </ToggleGroup>
          {backend.snapshot && backend.snapshot.minute !== minute && (
            <p className="mt-2 text-ui text-text-secondary">Reports as of <time className="t">{clock(backend.snapshot.minute)}</time></p>
          )}
        </div>

        {selectedId && (selectedStation || selectedLine) && (
          <section aria-label="Selected asset" className="shrink-0 border-b bg-primary/5 p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm leading-snug font-semibold">{assetName(selectedId)}</h2>
              <Button variant="ghost" size="icon-xs" onClick={closeDetails} aria-label="Close asset details"><X /></Button>
            </div>
            <p className="mt-1 text-ui text-text-secondary">
              {[selectedLine?.circuit, selectedStation?.municipality, selectedLine && `${selectedLine.voltage} kV`].filter(Boolean).join(' · ')}
            </p>
            {selectedStatus && <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant={statusBadge[selectedStatus.state]} shape="square" className="text-ui">{selectedStatus.label}</Badge>
              <span className="text-ui text-text-secondary tabular-nums">Observed {reportTime(selectedStatus.observedAt)}</span>
            </div>}
            <div className="mt-3">
              <AssetFacts key={selectedId} subjectRef={selectedStation?.subjectRef ?? `circuit:${selectedId}`}
                snapshot={backend.snapshot} failed={backend.failed} />
            </div>
          </section>
        )}

        {visible.length ? (
          <ul aria-label="Affected grid assets" className="divide-y divide-border">
            {visible.map(([id, status]) => {
              const name = assetName(id);
              const locality = stationsById.get(id)?.municipality;
              const repeatsLocality = locality && (name === locality || name.startsWith(`${locality} `) || name.startsWith(`${locality}-`));
              const identifier = linesById.get(id)?.circuit ?? (repeatsLocality ? undefined : locality);
              const look = stateLook[status.state];
              return (
                <li key={id}>
                  <Pressable className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent aria-pressed:bg-primary/10"
                    aria-pressed={id === selectedId} onClick={() => onSelect(id === selectedId ? undefined : id)}>
                    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center *:size-3"
                      style={{ color: statusColor[look.status] }}>{look.glyph}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-foreground">{name}</span>
                      {identifier && <span className="block text-ui text-text-secondary tabular-nums">{identifier}</span>}
                    </span>
                    {(scope === 'grid' || status.state === 'underControl') &&
                      <span className="max-w-24 text-right text-ui text-text-secondary">{status.label}</span>}
                  </Pressable>
                </li>
              );
            })}
          </ul>
        ) : <p role="status" className="p-4 text-sm text-muted-foreground">
          {backend.failed ? 'Grid reports are unavailable.' : !backend.snapshot ? 'Loading grid reports…'
            : scope === 'out' ? 'No reported outages at this time.' : scope === 'risk' ? 'No assets reported at risk at this time.' : 'No affected assets reported at this time.'}
        </p>}
      </aside>

      <InteractiveMap bounds={bounds} views={views} tilesUrl={tilesUrl} fallbackBasemap={fallbackBasemap}
        labels={labels} lines={incidentLines(connections, shown, selectedId)} areas={[]} legend={reportedLegend} markers={markers}
        selectedId={selectedId} selectedPosition={selectedId ? linePositions.get(selectedId) ?? selectedStation?.position : undefined} />
    </div>
  );
});
