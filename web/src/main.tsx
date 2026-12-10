import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from '@/app/App';
import { getMockSource } from '@/app/incidents/data/mock-source';
import { IncidentDashboard } from '@/app/incidents/IncidentDashboard';
import { TooltipProvider } from '@/components/ui/tooltip';

// The design system reference loads on demand.
const DesignSystem = lazy(() => import('@/design-system/DesignSystem').then((m) => ({ default: m.DesignSystem })));
const DS_HASH = '#/design-system';
const INCIDENTS_HASH = '#/incidents';

/** The current location hash, kept in step with hashchange. */
function useHash() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return hash;
}

/** Opens an incident. The incident view does not exist yet, so this only records it in the hash. */
function openIncident(id: string) {
  window.location.hash = `${INCIDENTS_HASH}/${encodeURIComponent(id)}`;
}

/**
 * Routes by hash: #/design-system shows the design system reference, #/incidents the incident dashboard
 * (on mock data; #/incidents?mock=empty|loading|error shows a state), anything else the app.
 */
function Root() {
  const hash = useHash();
  if (hash.startsWith(DS_HASH)) return <Suspense fallback={null}><DesignSystem /></Suspense>;
  if (hash.startsWith(INCIDENTS_HASH)) {
    const mock = new URLSearchParams(hash.split('?')[1]).get('mock');
    return (
      <main className="min-h-full bg-background p-4 narrow:p-6">
        <IncidentDashboard source={getMockSource(mock)} onOpen={openIncident} />
      </main>
    );
  }
  return <App />;
}

const root = document.getElementById('root');
if (!root) throw new Error('The application root element is missing.');

createRoot(root).render(
  <StrictMode>
    <TooltipProvider>
      <Root />
    </TooltipProvider>
  </StrictMode>,
);
