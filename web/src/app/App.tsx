import { useEffect, useMemo, useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { BelgiumGridMap, gridScenarios as scenarios } from '@/map/BelgiumGridMap';
import { MapOptionPicker } from '@/map/MapOptionPicker';
import { ReplayTimeline } from '@/timeline/ReplayTimeline';
import { clock, minutes } from '@/map/grid-adapter';
import { Wordmark } from './icons';
import { INCIDENT_PLACEHOLDER, PLACEHOLDER as P } from './placeholder-data';

const replaySpeeds = [15, 30, 120];
const replayDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function App() {
  const [screen, setScreen] = useState(P.screens[0].id);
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
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<string>();
  const current = P.screens.find(({ id }) => id === screen) ?? P.screens[0];
  const nav = { screens: P.screens, current: screen, onSelect: (id: string) => { setPlaying(false); setScreen(id); }, label: P.screensLabel };

  return (
    <div className="relative flex min-h-full flex-col bg-card text-foreground">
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
            {screen === 'overview' && <LiveStatus live {...P.live} />}
            <NotificationsButton label={P.notifications.label} count={count} onClick={() => { setCount(0); setPlaying(false); setScreen('activity'); }} />
            <AssistantButton label={P.assistant.label} controls={P.assistant.panelId} expanded={assistantOpen}
              onToggle={() => setAssistantOpen((open) => !open)} />
            <UserMenu name={P.user.name} triggerLabel={P.user.triggerLabel} menuLabel={P.user.menuLabel}
              items={P.user.items.map((item) => ({ ...item, onSelect: () => console.info('user menu', item.id) }))} />
          </>
        )}
      />
      <main className={floating ? 'flex h-dvh flex-col' : 'min-h-0 flex-1'} aria-label={current.label}>
        {screen === 'map' && (
          <>
            <div className="min-h-0 flex-1">
              <BelgiumGridMap scenario={scenario} minute={Math.floor(minute)} selectedId={selectedId} onSelect={setSelectedId}
                onDetails={(id) => console.info('map details', id)}>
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
        {screen === 'overview' && (
          <IncidentScreen incident={INCIDENT_PLACEHOLDER} selectedAsset={selectedAsset} onAssetSelect={setSelectedAsset} />
        )}
      </main>
    </div>
  );
}
