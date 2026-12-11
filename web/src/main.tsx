import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AuthGate, type WorkspaceAccount } from '@/auth/AuthGate';
import { SignIn } from '@/auth/SignIn';
import { TooltipProvider } from '@/components/ui/tooltip';

declare const __LOCAL_AUTH_DISABLED__: boolean;

// The design system reference loads on demand.
const DesignSystem = lazy(() => import('@/design-system/DesignSystem').then((m) => ({ default: m.DesignSystem })));
const App = lazy(() => import('@/app/App').then((m) => ({ default: m.App })));
// The crisis room is a full-screen wall without the app bar, so it has its own route.
const CrisisRoomScreen = lazy(() => import('@/app/crisis-room/CrisisRoomScreen').then((m) => ({ default: m.CrisisRoomScreen })));
const DS_HASH = '#/design-system';
const CRISIS_ROOM_HASH = '#/crisis-room';

type Route = 'design-system' | 'crisis-room' | 'app';
const routeOf = (hash: string): Route =>
  hash.startsWith(DS_HASH) ? 'design-system' : hash.startsWith(CRISIS_ROOM_HASH) ? 'crisis-room' : 'app';

/** Shows the design system reference on #/design-system, the crisis room wall on #/crisis-room, otherwise the app. */
function Workspace({ account }: { account: WorkspaceAccount | null }) {
  const [route, setRoute] = useState(() => routeOf(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(routeOf(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return (
    <Suspense fallback={<SignIn state={{ kind: 'loading', message: 'Opening Axiom…' }} />}>
      {route === 'design-system' && <DesignSystem />}
      {route === 'crisis-room' && <CrisisRoomScreen />}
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
