import { useState } from 'react';
import { AppBar, AppBarLogo, AssistantButton, ContextSwitcher, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { getMockSource } from './incidents/data/mock-source';
import { IncidentDashboard } from './incidents/IncidentDashboard';
import { Wordmark } from './icons';
import { PLACEHOLDER as P } from './placeholder-data';

function selectScreen(id: string) {
  window.location.hash = `#/${id}`;
}

/** The app shell keeps the navigation mounted while the current screen changes. */
export function App({ hash }: { hash: string }) {
  const [context, setContext] = useState(P.context.primary.id);
  const [count, setCount] = useState(P.notifications.count);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [path, query] = hash.split('?');
  const screenId = path.split('/')[1];
  const current = P.screens.find(({ id }) => id === screenId) ?? P.screens[0];
  const nav = { screens: P.screens, current: current.id, onSelect: selectScreen, label: P.screensLabel };
  const mock = new URLSearchParams(query).get('mock');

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
            <NotificationsButton label={P.notifications.label} count={count} onClick={() => { setCount(0); selectScreen('activity'); }} />
            <AssistantButton label={P.assistant.label} controls={P.assistant.panelId} expanded={assistantOpen}
              onToggle={() => setAssistantOpen((open) => !open)} />
            <UserMenu name={P.user.name} triggerLabel={P.user.triggerLabel} menuLabel={P.user.menuLabel}
              items={P.user.items.map((item) => ({ ...item, onSelect: () => console.info('user menu', item.id) }))} />
          </>
        )}
      />
      {current.id === 'incidents' ? (
        <main className="flex min-h-0 flex-1 flex-col items-start gap-4 bg-background p-4 narrow:p-6" aria-label={current.label}>
          <LiveStatus live={context === P.context.primary.id} {...P.live} />
          <IncidentDashboard
            className="w-full"
            source={getMockSource(mock)}
            onOpen={(id) => selectScreen(`incidents/${encodeURIComponent(id)}`)}
          />
        </main>
      ) : <main className="min-h-0 flex-1" aria-label={current.label} />}
    </div>
  );
}
