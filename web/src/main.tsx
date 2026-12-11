import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { isCrisisRoomRoute } from '@/app/workspace-copy';
import { AuthGate, type WorkspaceAccount } from '@/auth/AuthGate';
import { TooltipProvider } from '@/components/ui/tooltip';

declare const __LOCAL_AUTH_DISABLED__: boolean;

// The design system reference loads on demand.
const DesignSystem = lazy(() => import('@/design-system/DesignSystem').then((m) => ({ default: m.DesignSystem })));
const App = lazy(() => import('@/app/App').then((m) => ({ default: m.App })));
const Analysis = lazy(() => import('@/analysis/AnalysisWorkspace').then((m) => ({ default: m.AnalysisWorkspace })));

function workspaceRoute() {
  const route = window.location.hash;
  if (route.startsWith('#/design-system')) return 'design-system';
  if (route.split('?', 1)[0] === '#/analysis') return 'analysis';
  return 'app';
}

function Workspace({ account }: { account: WorkspaceAccount | null }) {
  const [route, setRoute] = useState(workspaceRoute);
  useEffect(() => {
    const onHash = () => {
      if (!isCrisisRoomRoute() && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => {});
      }
      setRoute(workspaceRoute());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return (
    <Suspense fallback={
      <main className="grid min-h-dvh place-items-center bg-background px-4 text-sm text-text-secondary">
        <p role="status">{route === 'analysis' ? 'Loading Analysis…' : 'Loading workspace…'}</p>
      </main>
    }>
      {route === 'design-system' && <DesignSystem />}
      {route === 'analysis' && <Analysis account={account} />}
      {route === 'app' && <App account={account} />}
    </Suspense>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('The application root element is missing.');

const skipLocalSignIn = __LOCAL_AUTH_DISABLED__ &&
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

createRoot(root).render(
  <StrictMode>
    <TooltipProvider>
      {skipLocalSignIn
        ? <Workspace account={null} />
        : <AuthGate>{(account) => <Workspace account={account} />}</AuthGate>}
    </TooltipProvider>
  </StrictMode>,
);
