import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceAccount } from '@/auth/AuthGate';
import { AppBar, AppBarLogo, AssistantButton, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { ChatDock, useChatDock } from '@/chat/ChatDock';
import { Dashboard } from '@/dashboard/Dashboard';
import { ConflictRoom } from '@/incident/ConflictRoom';
import { ReviewContext, type ReviewContextValue } from '@/incident/review-context';
import { CrisisClock, useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { incidentMapData } from '@/incident/incident-map';
import { seconds } from '@/incident/model';
import { BelgiumGridMap } from '@/map/BelgiumGridMap';
import { MapOptionPicker } from '@/map/MapOptionPicker';
import { ReplayTimeline } from '@/timeline/ReplayTimeline';
import { clock, minutes, type GridData } from '@/map/grid-adapter';
import { gridSubjects, reportedAssets } from '@/map/reported-assets';
import { useReplaySnapshot, useWinterStormFacts } from '@/map/use-winter-storm-facts';
import { readReplayHistory, type FactDetail } from '@/map/winter-storm-facts';
import { ActivityReplay } from './activity-replay';
import { Wordmark } from './icons';
import { workspaceCopy as copy, workspaceScreenHref } from './workspace-copy';
import { activityFactsFromHistory, withBackendReports } from './winter-storm/backend-replay';
import { readIncidents } from './winter-storm/incident-api';
import { winterStorm } from './winter-storm/replay';
import { withIncidentAssetStatuses, workspaceData } from './winter-storm/workspace-data';

declare const __BELGIUM_MAP_DATA__: GridData;
const grid = __BELGIUM_MAP_DATA__;
const subjects = gridSubjects(grid);
const crisisStart = seconds(winterStorm.start);
const crisisEnd = seconds(winterStorm.end);
const mapStart = minutes(winterStorm.start);
const mapEnd = minutes(winterStorm.end);
const replaySpeeds = [15, 30, 120];
const replayDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const incidentHash = '#/incidents/';

function screenRoute() {
  return copy.screens.find(({ id }) => workspaceScreenHref(id) === window.location.hash)?.id ?? 'dashboard';
}

function incidentRoute() {
  if (!window.location.hash.startsWith(incidentHash)) return {};
  const [encoded, query] = window.location.hash.slice(incidentHash.length).split('?', 2);
  try {
    const time = Number(new URLSearchParams(query).get('at'));
    return { id: decodeURIComponent(encoded), at: time >= crisisStart && time <= crisisEnd ? time : undefined };
  } catch {
    return {};
  }
}

export function App({ account }: { account: WorkspaceAccount | null }) {
  const [screen, setScreenState] = useState(screenRoute);
  const [incidentId, setIncidentId] = useState(() => incidentRoute().id);
  const [now, setNow] = useState(() => incidentRoute().at ?? seconds(winterStorm.initial));
  const floating = screen === 'map';
  const dashboard = screen === 'dashboard';
  const [crisisPlaying, setCrisisPlaying] = useState(true);
  const [crisisSpeed, setCrisisSpeed] = useState<ClockSpeed>(1);
  const stopCrisisClock = useCallback(() => setCrisisPlaying(false), []);
  useCrisisClock({ now, end: crisisEnd, playing: dashboard && crisisPlaying, speed: crisisSpeed, onChange: setNow, onStop: stopCrisisClock });
  useEffect(() => {
    const onHash = () => {
      const { id, at } = incidentRoute();
      setIncidentId(id);
      setScreenState(screenRoute());
      if (at !== undefined) setNow(at);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openIncident = (id: string) => {
    window.location.hash = `${incidentHash}${encodeURIComponent(id)}?at=${Math.floor(now)}`;
    window.scrollTo(0, 0);
  };
  const closeIncident = () => { if (incidentId) window.location.hash = '#/'; };

  const [history, setHistory] = useState<FactDetail[] | null>();
  useEffect(() => {
    const controller = new AbortController();
    readReplayHistory(winterStorm.date, mapEnd, controller.signal).then((details) => {
      if (!controller.signal.aborted) setHistory(details);
    }).catch(() => {
      if (!controller.signal.aborted) setHistory(null);
    });
    return () => controller.abort();
  }, []);
  const historyStatus = history === undefined ? 'loading' : history === null ? 'unavailable' : 'ready';
  const activityFacts = useMemo(() => activityFactsFromHistory(winterStorm.date, history ?? [], subjects), [history]);

  const [selectedId, setSelectedId] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const setScreen = (id: string) => {
    setPlaying(false);
    setCrisisPlaying(false);
    window.location.hash = workspaceScreenHref(id);
    if (id !== 'analysis') setScreenState(id);
  };
  const minute = now / 60;
  const clockMinute = Math.floor(now / 60);
  const facts = useWinterStormFacts(dashboard || floating ? winterStorm.date : undefined, clockMinute,
    floating ? playing : crisisPlaying, dashboard);

  const accessToken = account?.accessToken;
  const readIncidentSnapshot = useCallback((date: string, time: number, signal: AbortSignal) =>
    readIncidents(date, time, signal, accessToken), [accessToken]);
  // The full map reads the incident reports once, then applies their replay timestamps locally.
  const incidentReplay = useReplaySnapshot(dashboard || floating ? winterStorm.date : undefined,
    floating ? mapEnd : clockMinute, dashboard && crisisPlaying, readIncidentSnapshot);
  const incidentStatus = incidentReplay.snapshot ? 'ready' : incidentReplay.failed ? 'unavailable' : 'loading';
  const data = useMemo(() => workspaceData(dashboard ? incidentReplay.snapshot : undefined, dashboard ? facts.snapshot : undefined, subjects),
    [incidentReplay.snapshot, facts.snapshot, dashboard]);
  const incidentMembers = useMemo(() => new Map(data.incidents.map(({ id, mapAssets }) => [id, new Set(mapAssets)])), [data.incidents]);
  const crisis = useMemo(() => withBackendReports(data, history ?? [], subjects, incidentMembers), [data, history, incidentMembers]);
  const incident = crisis.incidents.find(({ id }) => id === incidentId);
  const assets = useMemo(() => reportedAssets(facts.snapshot?.facts ?? [], subjects), [facts.snapshot]);
  const assetSnapshot = floating && !facts.snapshot ? undefined : incidentReplay.snapshot;
  const previewAssets = useMemo(() => withIncidentAssetStatuses(assets, assetSnapshot, subjects, facts.snapshot?.validAt),
    [assets, assetSnapshot, facts.snapshot?.validAt]);
  const reportedOut = [...previewAssets.values()].filter(({ state }) => state === 'out' || state === 'underControl').length;
  const crisisMap = useMemo(() => {
    const involved = new Set([...previewAssets.keys(), ...data.incidents.flatMap(({ mapAssets }) => mapAssets)]);
    return incidentMapData(grid, previewAssets, involved);
  }, [previewAssets, data.incidents]);
  const incidentMap = useMemo(() => incident?.mapAssets.length
    ? incidentMapData(grid, previewAssets, new Set(incident.mapAssets)) : crisisMap, [incident?.mapAssets, previewAssets, crisisMap]);
  const mapEvents = useMemo(() => crisis.log.map(({ at }) => minutes(at)), [crisis.log]);

  const [conflictId, setConflictId] = useState<string>();
  const reviews: ReviewContextValue = { crisis, now, openConflict: setConflictId };
  const crisisClock = (
    <CrisisClock now={now} start={crisisStart} end={crisisEnd} playing={crisisPlaying} speed={crisisSpeed}
      onChange={setNow} onPlayingChange={setCrisisPlaying} onSpeedChange={setCrisisSpeed} />
  );

  useEffect(() => {
    if (!playing || !floating) return;
    let frame: number;
    let previous = performance.now();
    function advance(frameTime: number) {
      const elapsed = Math.max(0, frameTime - previous);
      previous = frameTime;
      setNow((time) => Math.min(crisisEnd, time + elapsed * speed * 60 / 1000));
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, floating, speed]);

  useEffect(() => {
    if (now >= crisisEnd) setPlaying(false);
  }, [now]);

  function seek(time: number) {
    setPlaying(false);
    setNow(time * 60);
  }

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
    } else {
      if (now >= crisisEnd) setNow(crisisStart);
      setPlaying(true);
    }
  }

  const assistant = useChatDock();
  const assistantTrigger = useRef<HTMLButtonElement>(null);
  const current = copy.screens.find(({ id }) => id === screen) ?? copy.screens[0];
  const openOnMap = () => setScreen('map');
  const nav = { screens: copy.screens, current: screen, onSelect: setScreen, label: copy.screensLabel };

  return (
    <ReviewContext.Provider value={reviews}>
      <ChatDock id="assistant-panel" open={assistant.open} onClose={assistant.close} triggerRef={assistantTrigger}
        labels={copy.assistant} suggestions={[]}
        workspaceClassName="relative bg-card text-foreground">
        <AppBar
          floating={floating}
          status={<LiveStatus live={false} liveLabel="Live" offLabel="Replay" />}
          logo={<AppBarLogo href={copy.homeHref}><Wordmark /></AppBarLogo>}
          tabs={<ScreenTabs {...nav} />}
          menu={<ScreenMenu {...nav} />}
          search={<SearchButton {...copy.search} disabled />}
          actions={(
            <>
              <NotificationsButton label="Notifications" count={0} onClick={() => setScreen('activity')} />
              <AssistantButton ref={assistantTrigger} label="Assistant" controls="assistant-panel" expanded={assistant.open}
                onToggle={assistant.toggle} />
              {account && (
                <UserMenu name={account.name} triggerLabel={copy.user.triggerLabel} menuLabel={copy.user.menuLabel}
                  items={[{ id: 'sign-out', label: account.signingOut ? 'Signing out…' : 'Sign out',
                    onSelect: account.signOut, disabled: account.signingOut, keepOpen: true }]} error={account.signOutError} />
              )}
            </>
          )}
        />
        <main className={floating ? 'flex h-dvh flex-col group-data-docked/chat:h-full' : 'min-h-0 flex-1 group-data-docked/chat:overflow-auto'} aria-label={current.label}>
          {floating && (
            <>
              <div className="min-h-0 flex-1">
                <BelgiumGridMap backend={{ ...facts, assets: previewAssets }} selectedId={selectedId} onSelect={setSelectedId}>
                  <MapOptionPicker options={[winterStorm]} value={winterStorm.id} label="Incident scenario" onValueChange={() => {}} />
                </BelgiumGridMap>
              </div>
              <div className="shrink-0 p-3 max-narrow:p-2">
                <ReplayTimeline start={mapStart} end={mapEnd} time={minute} dateLabel={replayDate.format(new Date(winterStorm.date))}
                  events={mapEvents} playing={playing} speed={speed} speeds={replaySpeeds} formatTime={clock}
                  onSeek={seek} onScrubStart={() => setPlaying(false)} onTogglePlayback={togglePlayback} onSpeedChange={setSpeed} labels={copy.replay} />
              </div>
            </>
          )}
          {screen === 'activity' && <ActivityReplay time={now} setTime={setNow} facts={activityFacts} reportStatus={historyStatus} />}
          {dashboard && !incident && (
            <Dashboard crisis={crisis} crisisMap={crisisMap} now={now} clock={crisisClock}
              reportMinute={facts.snapshot?.minute ?? incidentReplay.snapshot?.minute} reportStatus={historyStatus} incidentStatus={incidentStatus}
              reportedOut={reportedOut}
              onOpen={openIncident} onOpenMap={openOnMap} />
          )}
          {dashboard && incident && (
            <IncidentScreen key={incident.id} crisis={crisis} incident={incident} map={incidentMap}
              now={now} clock={crisisClock} onBack={closeIncident} onOpenMap={openOnMap}
              onSeek={(time) => { setCrisisPlaying(false); setNow(time); }} onScrubStart={stopCrisisClock} />
          )}
        </main>
        <ConflictRoom conflictId={conflictId} onClose={() => setConflictId(undefined)} onOpenIncident={openIncident} />
      </ChatDock>
    </ReviewContext.Provider>
  );
}
