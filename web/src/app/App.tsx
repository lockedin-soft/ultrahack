import { useMemo, useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, ContextSwitcher, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { InteractiveMap } from '@/map/InteractiveMap';
import { MapTimeControl } from '@/map/MapTimeControl';
import { bounds, clock, incidentLines, legend, minutes, situationAt, stateLook, views, type GridData } from '@/map/grid-adapter';
import { Wordmark } from './icons';
import { INCIDENT_PLACEHOLDER, PLACEHOLDER as P } from './placeholder-data';

declare const __HAS_MAP_TILES__: boolean;
declare const __BELGIUM_MAP_DATA__: GridData;
const { stations, connections, labels, scenarios } = __BELGIUM_MAP_DATA__;
const stationsById = new Map(stations.map((station) => [station.id, station]));
const tilesUrl = __HAS_MAP_TILES__ ? `${import.meta.env.BASE_URL}tiles/ultrahack.pmtiles` : undefined;

export function App() {
  const [screen, setScreen] = useState(P.screens[0].id);
  const floating = screen === 'map';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const station = selectedId ? stationsById.get(selectedId) : undefined;
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const scenario = scenarios.find(({ id }) => id === scenarioId) ?? scenarios[0];
  const [minute, setMinute] = useState(minutes(scenario.initial));
  const situation = useMemo(() => situationAt(scenario, minute), [scenario, minute]);
  const lines = useMemo(() => incidentLines(connections, situation), [situation]);
  const stationState = station && situation.get(station.id);
  const [context, setContext] = useState(P.context.primary.id);
  const [count, setCount] = useState(P.notifications.count);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<string>();
  const current = P.screens.find(({ id }) => id === screen) ?? P.screens[0];
  const nav = { screens: P.screens, current: screen, onSelect: setScreen, label: P.screensLabel };

  return (
    <div className="relative flex min-h-full flex-col bg-card text-foreground">
      <AppBar
        floating={floating}
        status={<LiveStatus live={context === P.context.primary.id} {...P.live} />}
        logo={(
          <AppBarLogo href={P.homeHref}>
            <Wordmark />
          </AppBarLogo>
        )}
        switcher={(
          <ContextSwitcher {...P.context} value={context} onSelect={(id) => { setContext(id); console.info('context', id); }} />
        )}
        tabs={<ScreenTabs {...nav} />}
        menu={<ScreenMenu {...nav} />}
        search={<SearchButton {...P.search} onOpen={() => console.info('search opened')} />}
        actions={(
          <>
            {screen === 'overview' && <LiveStatus live={context === P.context.primary.id} {...P.live} />}
            <NotificationsButton label={P.notifications.label} count={count} onClick={() => { setCount(0); setScreen('activity'); }} />
            <AssistantButton label={P.assistant.label} controls={P.assistant.panelId} expanded={assistantOpen}
              onToggle={() => setAssistantOpen((open) => !open)} />
            <UserMenu name={P.user.name} triggerLabel={P.user.triggerLabel} menuLabel={P.user.menuLabel}
              items={P.user.items.map((item) => ({ ...item, onSelect: () => console.info('user menu', item.id) }))} />
          </>
        )}
      />
      <main className={floating ? 'h-dvh' : 'min-h-0 flex-1'} aria-label={current.label}>
        {screen === 'map' && <InteractiveMap bounds={bounds} views={views} tilesUrl={tilesUrl}
          labels={labels} lines={lines} areas={[]} legend={legend}
          markers={stations.map((item) => {
            const state = situation.get(item.id)?.state;
            return { ...item, status: state ? stateLook[state].status : item.status, icon: state && stateLook[state].glyph,
              onSelect: () => setSelectedId(item.id) };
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
              </>
            ),
            actions: [{ label: 'View details', onClick: () => console.info('map details', station.id) }],
          }}
          onClose={() => setSelectedId(null)}>
          <MapTimeControl options={scenarios} value={scenario.id} label="Incident scenario" timeLabel="Time"
            onValueChange={(id) => {
              const next = scenarios.find((item) => item.id === id);
              if (!next) return;
              setScenarioId(id);
              setMinute(minutes(next.initial));
            }}
            start={minutes(scenario.start)} end={minutes(scenario.end)} minute={minute} onMinuteChange={setMinute} format={clock} />
        </InteractiveMap>}
        {screen === 'overview' && (
          <IncidentScreen incident={INCIDENT_PLACEHOLDER} selectedAsset={selectedAsset} onAssetSelect={setSelectedAsset} />
        )}
      </main>
    </div>
  );
}
