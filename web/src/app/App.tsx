import { useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { BelgiumGridMap, gridScenarios as scenarios } from '@/map/BelgiumGridMap';
import { MapTimeControl } from '@/map/MapTimeControl';
import { clock, minutes } from '@/map/grid-adapter';
import { Wordmark } from './icons';
import { INCIDENT_PLACEHOLDER, PLACEHOLDER as P } from './placeholder-data';

export function App() {
  const [screen, setScreen] = useState(P.screens[0].id);
  const floating = screen === 'map';
  const [selectedId, setSelectedId] = useState<string>();
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const scenario = scenarios.find(({ id }) => id === scenarioId) ?? scenarios[0];
  const [minute, setMinute] = useState(minutes(scenario.initial));
  const [count, setCount] = useState(P.notifications.count);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<string>();
  const current = P.screens.find(({ id }) => id === screen) ?? P.screens[0];
  const nav = { screens: P.screens, current: screen, onSelect: setScreen, label: P.screensLabel };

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
            <NotificationsButton label={P.notifications.label} count={count} onClick={() => { setCount(0); setScreen('activity'); }} />
            <AssistantButton label={P.assistant.label} controls={P.assistant.panelId} expanded={assistantOpen}
              onToggle={() => setAssistantOpen((open) => !open)} />
            <UserMenu name={P.user.name} triggerLabel={P.user.triggerLabel} menuLabel={P.user.menuLabel}
              items={P.user.items.map((item) => ({ ...item, onSelect: () => console.info('user menu', item.id) }))} />
          </>
        )}
      />
      <main className={floating ? 'h-dvh' : 'min-h-0 flex-1'} aria-label={current.label}>
        {screen === 'map' && <BelgiumGridMap scenario={scenario} minute={minute} selectedId={selectedId} onSelect={setSelectedId}
          onDetails={(id) => console.info('map details', id)}>
          <MapTimeControl options={scenarios} value={scenario.id} label="Incident scenario" timeLabel="Time"
            onValueChange={(id) => {
              const next = scenarios.find((item) => item.id === id);
              if (!next) return;
              setScenarioId(id);
              setMinute(minutes(next.initial));
            }}
            start={minutes(scenario.start)} end={minutes(scenario.end)} minute={minute} onMinuteChange={setMinute} format={clock} />
        </BelgiumGridMap>}
        {screen === 'overview' && (
          <IncidentScreen incident={INCIDENT_PLACEHOLDER} selectedAsset={selectedAsset} onAssetSelect={setSelectedAsset} />
        )}
      </main>
    </div>
  );
}
