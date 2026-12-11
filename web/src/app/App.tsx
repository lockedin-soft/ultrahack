import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceAccount } from '@/auth/AuthGate';
import { AppBar, AppBarLogo, AssistantButton, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { askReplay } from '@/chat/ask-replay';
import { ChatDock, useChatDock } from '@/chat/ChatDock';
import { Dashboard } from '@/dashboard/Dashboard';
import { ConflictRoom } from '@/incident/ConflictRoom';
import { ReviewContext, type ReviewContextValue } from '@/incident/review-context';
import { CrisisClock, useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { incidentMapData } from '@/incident/incident-map';
import { seconds } from '@/incident/model';
import { BelgiumGridMap } from '@/map/BelgiumGridMap';
import { ReplayTimeline } from '@/timeline/ReplayTimeline';
import { clock, minutes, type GridData } from '@/map/grid-adapter';
import { gridSubjects, reportedAssets } from '@/map/reported-assets';
import { useReplaySnapshot, useWinterStormFacts } from '@/map/use-winter-storm-facts';
import { readReplayHistory, type FactDetail } from '@/map/winter-storm-facts';
import { CrisisRoom } from './crisis-room/CrisisRoom';
import { ActivityReplay } from './activity-replay';
import { Wordmark } from './icons';
import { navigateWorkspaceScreen, workspaceCopy as copy, workspaceReplayTime, workspaceScreenHref } from './workspace-copy';
import { activityFactsFromHistory, withBackendReports } from './winter-storm/backend-replay';
import { incidentReportNames, readIncidentReport, readIncidents } from './winter-storm/incident-api';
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
  const path = window.location.hash.split('?', 1)[0];
  return copy.screens.find(({ id }) => workspaceScreenHref(id) === path)?.id ?? 'dashboard';
}

function incidentRoute() {
  if (!window.location.hash.startsWith(incidentHash)) return undefined;
  const [encoded] = window.location.hash.slice(incidentHash.length).split('?', 1);
  try {
    return decodeURIComponent(encoded) || undefined;
  } catch {
    return undefined;
  }
}

export function App({ account }: { account: WorkspaceAccount | null }) {
  const [screen, setScreenState] = useState(screenRoute);
  const [incidentId, setIncidentId] = useState(incidentRoute);
  const [now, setNow] = useState(() => workspaceReplayTime(window.location.hash, crisisStart, crisisEnd) ?? seconds(winterStorm.initial));
  const isMap = screen === 'map';
  const dashboard = screen === 'dashboard';
  const wall = screen === 'crisis-room';
  const overview = dashboard || wall;
  const [crisisPlaying, setCrisisPlaying] = useState(false);
  const [crisisSpeed, setCrisisSpeed] = useState<ClockSpeed>(1);
  const stopCrisisClock = useCallback(() => setCrisisPlaying(false), []);
  useCrisisClock({ now, end: crisisEnd, playing: dashboard && crisisPlaying, speed: crisisSpeed, onChange: setNow, onStop: stopCrisisClock });
  useEffect(() => {
    const onHash = () => {
      const at = workspaceReplayTime(window.location.hash, crisisStart, crisisEnd);
      setIncidentId(incidentRoute());
      setScreenState(screenRoute());
      setPlaying(false);
      if (at !== undefined) { setCrisisPlaying(false); setNow(at); }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openIncident = (id: string) => {
    setCrisisPlaying(false);
    window.location.hash = `${incidentHash}${encodeURIComponent(id)}?at=${Math.floor(now)}`;
    window.scrollTo(0, 0);
  };
  const closeIncident = () => { if (incidentId) window.location.hash = workspaceScreenHref('dashboard', now); };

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
    navigateWorkspaceScreen(id, now);
  };
  const minute = now / 60;
  const clockMinute = Math.floor(now / 60);
  const facts = useWinterStormFacts(overview || isMap ? winterStorm.date : undefined, clockMinute,
    isMap ? playing : dashboard && crisisPlaying, dashboard);

  const accessToken = account?.accessToken;
  const readIncidentSnapshot = useCallback((date: string, time: number, signal: AbortSignal) =>
    readIncidents(date, time, signal, accessToken), [accessToken]);
  // The full map reads the incident reports once, then applies their replay timestamps locally.
  const incidentReplay = useReplaySnapshot(overview || isMap ? winterStorm.date : undefined,
    isMap ? mapEnd : clockMinute, dashboard && crisisPlaying, readIncidentSnapshot);
  const incidentStatus = incidentReplay.snapshot ? 'ready' : incidentReplay.failed ? 'unavailable' : 'loading';
  const data = useMemo(() => workspaceData(overview ? incidentReplay.snapshot : undefined, overview ? facts.snapshot : undefined, subjects),
    [incidentReplay.snapshot, facts.snapshot, overview]);
  const incidentMembers = useMemo(() => new Map(data.incidents.map(({ id, mapAssets }) => [id, new Set(mapAssets)])), [data.incidents]);
  const crisis = useMemo(() => withBackendReports(data, history ?? [], subjects, incidentMembers), [data, history, incidentMembers]);
  const incident = crisis.incidents.find(({ id }) => id === incidentId);
  const assets = useMemo(() => reportedAssets(facts.snapshot?.facts ?? [], subjects), [facts.snapshot]);
  const assetSnapshot = isMap && !facts.snapshot ? undefined : incidentReplay.snapshot;
  const previewAssets = useMemo(() => withIncidentAssetStatuses(assets, assetSnapshot, subjects, facts.snapshot?.validAt),
    [assets, assetSnapshot, facts.snapshot?.validAt]);
  const mapBackend = useMemo(() => ({ snapshot: facts.snapshot, failed: facts.failed, assets: previewAssets }),
    [facts.snapshot, facts.failed, previewAssets]);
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
    if (!playing || !isMap) return;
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
  }, [playing, isMap, speed]);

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

  if (wall) {
    return <CrisisRoom crisis={crisis} now={now} map={crisisMap} assets={previewAssets} reportedOut={reportedOut}
      incidentStatus={incidentStatus} historyStatus={historyStatus}
      assetStatus={facts.snapshot ? 'ready' : facts.failed ? 'unavailable' : 'loading'}
      exitHref={workspaceScreenHref('dashboard', now)} onOpenIncident={openIncident} />;
  }

  return (
    <ReviewContext.Provider value={reviews}>
      <ChatDock id="assistant-panel" open={assistant.open} onClose={assistant.close} triggerRef={assistantTrigger}
        labels={copy.assistant} suggestions={Object.values(copy.assistant.reports)} playhead={clock(clockMinute)}
        onAsk={async (question, signal, previousQuestions) => {
          const reports = copy.assistant.reports;
          const type = (Object.keys(reports) as (keyof typeof reports)[])
            .find((key) => reports[key].toLowerCase() === question.toLowerCase());
          if (!type) return askReplay(question, clock(clockMinute), previousQuestions, accessToken, signal);
          const blob = await readIncidentReport(type, winterStorm.date, clockMinute, signal, accessToken);
          return { file: { name: incidentReportNames[type], blob } };
        }}
        workspaceClassName={isMap ? 'relative h-dvh bg-card text-foreground group-data-docked/chat:h-full' : 'relative bg-card text-foreground'}>
        <AppBar
          className={isMap ? 'shrink-0 border-b' : undefined}
          logo={<AppBarLogo href={workspaceScreenHref('dashboard', now)} edition={copy.edition}><Wordmark /></AppBarLogo>}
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
        <main className={isMap ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 group-data-docked/chat:overflow-auto'} aria-label={current.label}>
          {isMap && (
            <>
              <BelgiumGridMap backend={mapBackend} minute={clockMinute} selectedId={selectedId} onSelect={setSelectedId} />
              <div className="shrink-0 border-t">
                <ReplayTimeline start={mapStart} end={mapEnd} time={minute} dateLabel={replayDate.format(new Date(winterStorm.date))}
                  events={mapEvents} playing={playing} speed={speed} speeds={replaySpeeds} formatTime={clock}
                  onSeek={seek} onScrubStart={() => setPlaying(false)} onTogglePlayback={togglePlayback} onSpeedChange={setSpeed} labels={copy.replay} />
              </div>
            </>
          )}
          {screen === 'activity' && <ActivityReplay time={now} setTime={setNow} facts={activityFacts} reportStatus={historyStatus} />}
          {dashboard && !incidentId && (
            <Dashboard crisis={crisis} crisisMap={crisisMap} now={now} clock={crisisClock}
              reportMinute={facts.snapshot?.minute ?? incidentReplay.snapshot?.minute} reportStatus={historyStatus} incidentStatus={incidentStatus}
              reportedOut={reportedOut}
              onOpen={openIncident} onOpenMap={openOnMap} />
          )}
          {dashboard && incidentId && (
            <IncidentScreen key={incidentId} crisis={crisis} incident={incident} map={incidentMap}
              loading={incidentStatus === 'loading'} failed={incidentStatus === 'unavailable'}
              now={now} clock={crisisClock} onBack={closeIncident} onOpenMap={openOnMap}
              onSeek={(time) => { setCrisisPlaying(false); setNow(time); }} onScrubStart={stopCrisisClock} />
          )}
        </main>
        <ConflictRoom conflictId={conflictId} onClose={() => setConflictId(undefined)} onOpenIncident={openIncident} />
      </ChatDock>
    </ReviewContext.Provider>
  );
}
