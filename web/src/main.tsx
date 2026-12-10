import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from '@/app/App';
import { TooltipProvider } from '@/components/ui/tooltip';

// The design system reference loads on demand.
const DesignSystem = lazy(() => import('@/design-system/DesignSystem').then((m) => ({ default: m.DesignSystem })));
const DS_HASH = '#/design-system';

/** Shows the design system reference while the hash is #/design-system, otherwise the app. */
function Root() {
  const [ds, setDs] = useState(() => window.location.hash.startsWith(DS_HASH));
  useEffect(() => {
    const onHash = () => setDs(window.location.hash.startsWith(DS_HASH));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (ds) return <Suspense fallback={null}><DesignSystem /></Suspense>;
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
