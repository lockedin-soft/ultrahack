import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceAccount } from '@/auth/AuthGate';
import { AppBar, AppBarLogo, AssistantButton, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { ChatDock, useChatDock } from '@/chat/ChatDock';
import { Dashboard } from '@/dashboard/Dashboard';
import { CrisisClock, useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { incidentMapData, type IncidentMapData } from '@/incident/incident-map';
import { seconds } from '@/incident/model';
import { BelgiumGridMap, gridScenarios as scenarios } from '@/map/BelgiumGridMap';
import { MapOptionPicker } from '@/map/MapOptionPicker';
import { ReplayTimeline } from '@/timeline/ReplayTimeline';
import { clock, minutes, type GridData } from '@/map/grid-adapter';
import { ActivityReplay } from './activity-placeholder';
import { Wordmark } from './icons';
import { PLACEHOLDER as P } from './placeholder-data';
import { WINTER_STORM as CRISIS } from './winter-storm/crisis';

declare const __BELGIUM_MAP_DATA__: GridData;
const CRISIS_START = seconds(CRISIS.start);
const CRISIS_END = seconds(CRISIS.end);

/** #/incidents/<id> opens one incident on top of the Dashboard, so the browser's back button returns to the tiles. */
const INCIDENT_HASH = '#/incidents/';
const incidentFromHash = () => {
  const id = window.location.hash.startsWith(INCIDENT_HASH) ? decodeURIComponent(window.location.hash.slice(INCIDENT_HASH.length)) : undefined;
  return CRISIS.incidents.some((incident) => incident.id === id) ? id : undefined;
};

const replaySpeeds = [15, 30, 120];
const replayDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function App({ account }: { account: WorkspaceAccount | null }) {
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

  // The crisis clock: every Dashboard and incident screen shows what was known at `now`. It opens at the scenario's initial moment and runs live.
  const [now, setNow] = useState(seconds(CRISIS.initial));
  const [crisisPlaying, setCrisisPlaying] = useState(true);
  const [crisisSpeed, setCrisisSpeed] = useState<ClockSpeed>(1);
  const stopCrisisClock = useCallback(() => setCrisisPlaying(false), []);
  useCrisisClock({ now, end: CRISIS_END, playing: crisisPlaying, speed: crisisSpeed, onChange: setNow, onStop: stopCrisisClock });
  const clockMinute = Math.floor(now / 60);
  // Map pictures change once a minute at most, so they are computed per minute of the clock.
  const crisisMaps: Record<string, IncidentMapData> = useMemo(() => ({
    all: incidentMapData(__BELGIUM_MAP_DATA__, CRISIS.scenarioId, clockMinute),
    ...Object.fromEntries(CRISIS.incidents.map((item) => [item.id, incidentMapData(__BELGIUM_MAP_DATA__, CRISIS.scenarioId, clockMinute, item.mapAssets)])),
  }), [clockMinute]);
  const crisisClock = (
    <CrisisClock now={now} start={CRISIS_START} end={CRISIS_END} playing={crisisPlaying} speed={crisisSpeed}
      onChange={setNow} onPlayingChange={setCrisisPlaying} onSpeedChange={setCrisisSpeed} />
  );
  const floating = screen === 'map';
  const [selectedId, setSelectedId] = useState<string>();
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const scenario = scenarios.find(({ id }) => id === scenarioId) ?? scenarios[0];
  const [minute, setMinute] = useState(minutes(scenario.initial));
  const start = minutes(scenario.start);
  const end = minutes(scenario.end);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const events = useMemo(() => {
    const loggedTimes = new Map<string, number>();
    for (const { changes } of scenario.assets) {
      for (const { at, note, source } of changes) {
        loggedTimes.set(JSON.stringify([at, note, source]), minutes(at));
      }
    }
    return [...loggedTimes.values()];
  }, [scenario]);

  useEffect(() => {
    if (!playing || !floating) return;
    let frame: number;
    let previous = performance.now();
    function advance(now: number) {
      const elapsed = Math.max(0, now - previous);
      previous = now;
      setMinute((time) => Math.min(end, time + elapsed * speed / 1000));
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, floating, end, speed]);

  useEffect(() => {
    if (minute >= end) setPlaying(false);
  }, [minute, end]);

  function seek(time: number) {
    setPlaying(false);
    setMinute(time);
  }

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
    } else {
      if (minute >= end) setMinute(start);
      setPlaying(true);
    }
  }

  const [count, setCount] = useState(P.notifications.count);
  const assistant = useChatDock();
  const assistantTrigger = useRef<HTMLButtonElement>(null);
  const current = P.screens.find(({ id }) => id === screen) ?? P.screens[0];
  const openOnMap = () => {
    const next = scenarios.find(({ id }) => id === CRISIS.scenarioId);
    if (next) { setScenarioId(next.id); seek(clockMinute); }
    setCrisisPlaying(false);
    setScreen('map');
  };
  const nav = { screens: P.screens, current: screen, onSelect: (id: string) => { setPlaying(false); setScreen(id); }, label: P.screensLabel };

  return (
    <ChatDock id={P.assistant.panelId} open={assistant.open} onClose={assistant.close} triggerRef={assistantTrigger}
      labels={P.assistant.chat.labels} suggestions={P.assistant.chat.suggestions} onAsk={P.assistant.chat.onAsk}
      workspaceClassName="relative bg-card text-foreground">
      <AppBar
        floating={floating}
        status={<LiveStatus live {...P.live} />}
        logo={(
          <AppBarLogo href={P.homeHref}>
            <Wordmark />
          </AppBarLogo>
        )}
        tabs={<ScreenTabs {...nav} />}
        menu={<ScreenMenu {...nav} />}
        search={<SearchButton {...P.search} onOpen={() => console.info('search opened')} />}
        actions={(
          <>
            {screen === 'dashboard' && <LiveStatus live={crisisPlaying && crisisSpeed === 1} {...P.live} />}
            <NotificationsButton label={P.notifications.label} count={count} onClick={() => { setCount(0); setPlaying(false); setScreen('activity'); }} />
            <AssistantButton ref={assistantTrigger} label={P.assistant.label} controls={P.assistant.panelId} expanded={assistant.open}
              onToggle={assistant.toggle} />
            {account && (
              <UserMenu name={account.name} triggerLabel={P.user.triggerLabel} menuLabel={P.user.menuLabel}
                items={[{
                  id: 'sign-out', label: account.signingOut ? 'Signing out…' : 'Sign out',
                  onSelect: account.signOut, disabled: account.signingOut, keepOpen: true,
                }]} error={account.signOutError} />
            )}
          </>
        )}
      />
      <main className={floating ? 'flex h-dvh flex-col group-data-docked/chat:h-full' : 'min-h-0 flex-1 group-data-docked/chat:overflow-auto'} aria-label={current.label}>
        {screen === 'map' && (
          <>
            <div className="min-h-0 flex-1">
              <BelgiumGridMap scenario={scenario} minute={Math.floor(minute)} selectedId={selectedId} onSelect={setSelectedId}>
                <MapOptionPicker options={scenarios} value={scenario.id} label="Incident scenario" onValueChange={(id) => {
                  const next = scenarios.find((item) => item.id === id);
                  if (!next) return;
                  setScenarioId(id);
                  seek(minutes(next.initial));
                }} />
              </BelgiumGridMap>
            </div>
            <div className="shrink-0 p-3 max-narrow:p-2">
              <ReplayTimeline start={start} end={end} time={minute} dateLabel={replayDate.format(new Date(scenario.date))}
                events={events} playing={playing} speed={speed} speeds={replaySpeeds} formatTime={clock}
                onSeek={seek} onTogglePlayback={togglePlayback} onSpeedChange={setSpeed} labels={P.replay} />
            </div>
          </>
        )}
        {screen === 'activity' && <ActivityReplay />}
        {screen === 'dashboard' && !incident && (
          <Dashboard crisis={CRISIS} maps={crisisMaps} crisisMap={crisisMaps.all} now={now} clock={crisisClock} onOpen={openIncident} onOpenMap={openOnMap} />
        )}
        {screen === 'dashboard' && incident && (
          <IncidentScreen key={incident.id} crisis={CRISIS} incident={incident} map={incident.mapAssets.length ? crisisMaps[incident.id] : crisisMaps.all}
            now={now} clock={crisisClock} onBack={closeIncident} onOpenMap={openOnMap}
            onSeek={(time) => { setCrisisPlaying(false); setNow(time); }} />
        )}
      </main>
    </ChatDock>
  );
}
