import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Info, Layers3 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import './index.css';

function App() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a href="#workspace" className="sr-only z-50 bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-4">
        Skip to workspace
      </a>
      <header className="border-b bg-strip">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
          <div className="flex items-center gap-3">
            <Layers3 aria-hidden="true" className="size-6 text-muted-foreground" />
            <div>
              <p className="text-lg font-semibold tracking-tight">Ultrahack</p>
              <p className="text-xs text-muted-foreground">Crisis response intelligence</p>
            </div>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Workspace information">
                <Info aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={8}>
              Frontend workspace. No incident sources are connected.
            </TooltipContent>
          </Tooltip>
        </div>
      </header>
      <main id="workspace" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-12 outline-none">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow mb-2 text-muted-foreground">Operational workspace</p>
            <h1 className="text-3xl font-semibold tracking-tight">Common operational picture</h1>
          </div>
          <Badge variant="outline">No incident loaded</Badge>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Workspace ready</CardTitle>
            <CardDescription>The frontend is running. No operational data is loaded.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
              Incident information will be shown here when a data source is connected.
              This workspace does not send messages or contact external services.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('The application root element is missing.');

createRoot(root).render(
  <StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </StrictMode>,
);
