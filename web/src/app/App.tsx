import { useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, ContextSwitcher, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { IncidentScreen } from '@/incident/IncidentScreen';
import { Wordmark } from './icons';
import { INCIDENT_PLACEHOLDER, PLACEHOLDER as P } from './placeholder-data';

export function App() {
  const [screen, setScreen] = useState(P.screens[0].id);
  const [context, setContext] = useState(P.context.primary.id);
  const [count, setCount] = useState(P.notifications.count);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<string>();
  const current = P.screens.find(({ id }) => id === screen) ?? P.screens[0];
  const nav = { screens: P.screens, current: screen, onSelect: setScreen, label: P.screensLabel };

  return (
    <div className="relative flex min-h-full flex-col bg-card text-foreground">
      <AppBar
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
      <main className="min-h-0 flex-1" aria-label={current.label}>
        {screen === 'overview' && (
          <IncidentScreen incident={INCIDENT_PLACEHOLDER} selectedAsset={selectedAsset} onAssetSelect={setSelectedAsset} />
        )}
      </main>
    </div>
  );
}
