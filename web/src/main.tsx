import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from '@/app/App';
import { TooltipProvider } from '@/components/ui/tooltip';

// The design system reference loads on demand.
const DesignSystem = lazy(() => import('@/design-system/DesignSystem').then((m) => ({ default: m.DesignSystem })));
const DS_HASH = '#/design-system';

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

function Root() {
  const hash = useHash();
  if (hash.startsWith(DS_HASH)) return <Suspense fallback={null}><DesignSystem /></Suspense>;
  return <App hash={hash} />;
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
