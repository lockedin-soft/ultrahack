import { useState } from 'react';
import { CircleAlertIcon, LoaderCircleIcon, SearchXIcon } from 'lucide-react';
import { AppBar, AppBarLogo, AssistantButton, ContextSwitcher, LiveStatus, NotificationsButton, ScreenMenu, ScreenTabs, SearchButton, UserMenu } from '@/navigation';
import { IncidentBackLink, IncidentDetail } from './incidents/IncidentDetail';
import { IncidentGridMessage } from './incidents/IncidentGrid';
import { getMockIncidentDetail } from './incidents/data/mock-detail';
import { useIncidents, type IncidentSource } from './incidents/data/source';
import { getMockSource } from './incidents/data/mock-source';
import { IncidentDashboard } from './incidents/IncidentDashboard';
import { Wordmark } from './icons';
import { PLACEHOLDER as P } from './placeholder-data';

function selectScreen(id: string) {
  window.location.hash = `#/${id}`;
}

function IncidentRoute({ path, source, backHref }: { path: string; source: IncidentSource; backHref: string }) {
  const { status, data } = useIncidents(source);
  let id: string | undefined;
  try {
    id = decodeURIComponent(path);
  } catch {
    // Invalid URL encoding is handled by the same state as an unknown incident.
  }
  const incident = data.find((entry) => entry.id === id);

  if (status === 'ready' && incident) {
    return <IncidentDetail key={incident.id} incident={incident} detail={getMockIncidentDetail(incident)} backHref={backHref} />;
  }

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <IncidentBackLink href={backHref} />
      {status === 'loading' && (
        <IncidentGridMessage role="status" title="Loading incident" icon={<LoaderCircleIcon className="animate-spin" />} />
      )}
      {status === 'error' && (
        <IncidentGridMessage role="status" title="Incident could not be loaded" icon={<CircleAlertIcon />} />
      )}
      {status === 'ready' && (
        <IncidentGridMessage title="Incident not found" description="Return to Incidents to choose an available record." icon={<SearchXIcon />} />
      )}
    </section>
  );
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
  const source = getMockSource(mock);
  const detailPath = path.startsWith('#/incidents/') ? path.slice('#/incidents/'.length) : '';
  const querySuffix = query ? `?${query}` : '';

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
          {detailPath ? (
            <IncidentRoute key={querySuffix} path={detailPath} source={source} backHref={`#/incidents${querySuffix}`} />
          ) : (
            <>
              <LiveStatus live={context === P.context.primary.id} {...P.live} />
              <IncidentDashboard
                className="w-full"
                source={source}
                onOpen={(id) => selectScreen(`incidents/${encodeURIComponent(id)}${querySuffix}`)}
              />
            </>
          )}
        </main>
      ) : <main className="min-h-0 flex-1" aria-label={current.label} />}
    </div>
  );
}
