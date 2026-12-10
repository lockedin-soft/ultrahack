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
const DS_HASH = '#/design-system';

/** Shows the design system reference while the hash is #/design-system, otherwise the app. */
function Workspace({ account }: { account: WorkspaceAccount | null }) {
  const [ds, setDs] = useState(() => window.location.hash.startsWith(DS_HASH));
  useEffect(() => {
    const onHash = () => setDs(window.location.hash.startsWith(DS_HASH));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return (
    <Suspense fallback={<SignIn state={{ kind: 'loading', message: 'Opening Axiom…' }} />}>
      {ds ? <DesignSystem /> : <App account={account} />}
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
