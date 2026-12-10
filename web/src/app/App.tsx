import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, ContextSwitcher, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { Dashboard } from '@/dashboard/Dashboard';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { CrisisClock, useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { incidentMapData, type IncidentMapData } from '@/incident/incident-map';
import { seconds } from '@/incident/model';
import { InteractiveMap } from '@/map/InteractiveMap';
import { MapTimeControl } from '@/map/MapTimeControl';
import { bounds, clock, incidentLines, legend, minutes, situationAt, stateLook, views, type GridData } from '@/map/grid-adapter';
import { Wordmark } from './icons';
import { PLACEHOLDER as P } from './placeholder-data';
import { WINTER_STORM as CRISIS } from './winter-storm/crisis';

declare const __HAS_MAP_TILES__: boolean;
declare const __BELGIUM_MAP_DATA__: GridData;
const { stations, connections, labels, scenarios } = __BELGIUM_MAP_DATA__;
const stationsById = new Map(stations.map((station) => [station.id, station]));
const tilesUrl = __HAS_MAP_TILES__ ? `${import.meta.env.BASE_URL}tiles/ultrahack.pmtiles` : undefined;
const CRISIS_START = seconds(CRISIS.start);
const CRISIS_END = seconds(CRISIS.end);

/** #/incidents/<id> opens one incident on top of the Dashboard, so the browser's back button returns to the tiles. */
const INCIDENT_HASH = '#/incidents/';
const incidentFromHash = () => {
  const id = window.location.hash.startsWith(INCIDENT_HASH) ? decodeURIComponent(window.location.hash.slice(INCIDENT_HASH.length)) : undefined;
  return CRISIS.incidents.some((incident) => incident.id === id) ? id : undefined;
};

export function App() {
  const [screen, setScreenState] = useState(P.screens[0].id);
  const [incidentId, setIncidentId] = useState(incidentFromHash);
  useEffect(() => {
    const onHash = () => {
      const id = incidentFromHash();
      setIncidentId(id);
      if (id) setScreenState('dashboard');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openIncident = (id: string) => { window.location.hash = `${INCIDENT_HASH}${encodeURIComponent(id)}`; window.scrollTo(0, 0); };
  const closeIncident = () => { if (incidentId) window.location.hash = '#/'; };
  const setScreen = (id: string) => { closeIncident(); setScreenState(id); };
  const incident = CRISIS.incidents.find(({ id }) => id === incidentId);

  // The crisis clock: every screen shows what was known at `now`. It opens at the scenario's initial moment and runs live.
  const [now, setNow] = useState(seconds(CRISIS.initial));
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<ClockSpeed>(1);
  const stop = useCallback(() => setPlaying(false), []);
  useCrisisClock({ now, end: CRISIS_END, playing, speed, onChange: setNow, onStop: stop });
  const clockMinute = Math.floor(now / 60);
  // Map pictures change once a minute at most, so they are computed per minute of the clock.
  const crisisMaps: Record<string, IncidentMapData> = useMemo(() => ({
    all: incidentMapData(__BELGIUM_MAP_DATA__, CRISIS.scenarioId, clockMinute),
    ...Object.fromEntries(CRISIS.incidents.map((item) => [item.id, incidentMapData(__BELGIUM_MAP_DATA__, CRISIS.scenarioId, clockMinute, item.mapAssets)])),
  }), [clockMinute]);
  const crisisClock = (
    <CrisisClock now={now} start={CRISIS_START} end={CRISIS_END} playing={playing} speed={speed}
      onChange={setNow} onPlayingChange={setPlaying} onSpeedChange={setSpeed} />
  );
  const openOnMap = () => {
    const next = scenarios.find(({ id }) => id === CRISIS.scenarioId);
    if (next) { setScenarioId(next.id); setMinute(clockMinute); }
    setScreen('map');
  };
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
            {screen === 'dashboard' && <LiveStatus live={context === P.context.primary.id} {...P.live} />}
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
        {screen === 'dashboard' && !incident && (
          <Dashboard crisis={CRISIS} maps={crisisMaps} crisisMap={crisisMaps.all} now={now} clock={crisisClock} onOpen={openIncident} onOpenMap={openOnMap} />
        )}
        {screen === 'dashboard' && incident && (
          <IncidentScreen key={incident.id} crisis={CRISIS} incident={incident} map={incident.mapAssets.length ? crisisMaps[incident.id] : crisisMaps.all}
            now={now} clock={crisisClock} onBack={closeIncident} onOpenMap={openOnMap}
            onSeek={(time) => { setPlaying(false); setNow(time); }} />
        )}
      </main>
    </div>
  );
}
