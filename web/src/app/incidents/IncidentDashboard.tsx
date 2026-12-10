import { useId, useMemo } from 'react';
import { CircleAlertIcon, LoaderCircleIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useIncidents, type IncidentSource } from './data/source';
import { INCIDENT_METRICS } from './incident-metrics';
import { INCIDENT_VIEWS } from './incident-views';
import { IncidentGrid, IncidentGridMessage } from './IncidentGrid';
import type { IncidentMetricDef, IncidentViewDef } from './types';

export type IncidentDashboardProps = {
  /** Where the incidents come from. Keep the same object between renders, or the list loads again. */
  source: IncidentSource;
  /** Called by View on a card. */
  onOpen: (incidentId: string) => void;
  /** The tabs. Default INCIDENT_VIEWS (Ongoing, Historical). */
  views?: IncidentViewDef[];
  /** The counters on each card. Default INCIDENT_METRICS. */
  metrics?: IncidentMetricDef[];
  /** The screen title. */
  title?: string;
  className?: string;
};

/** The incident dashboard: a tab per view, each with its count, over a grid of incident cards. */
export function IncidentDashboard({
  source, onOpen, views = INCIDENT_VIEWS, metrics = INCIDENT_METRICS, title = 'Incidents', className,
}: IncidentDashboardProps) {
  const { status, data, error } = useIncidents(source);
  const titleId = useId();
  const byView = useMemo(
    () => new Map(views.map((view) => [view.id, data.filter(view.filter).sort(view.sort)])),
    [views, data],
  );

  return (
    // font-display-scope: the dashboard follows the card design reference, set in the display font (Outfit).
    <section aria-labelledby={titleId} className={cn('font-display-scope flex flex-col gap-4', className)}>
      <h1 id={titleId} className="text-title font-medium">{title}</h1>
      {status === 'error' && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Incidents could not be loaded</AlertTitle>
          <AlertDescription>{error?.message}</AlertDescription>
        </Alert>
      )}
      {status !== 'error' && views.length > 0 && (
        <Tabs defaultValue={views[0].id} className="gap-4">
          <TabsList aria-label="Incident views">
            {views.map((view) => (
              <TabsTrigger key={view.id} value={view.id} className="px-2.5">
                {view.label}
                {status === 'ready' && <Badge variant="count">{byView.get(view.id)?.length ?? 0}</Badge>}
              </TabsTrigger>
            ))}
          </TabsList>
          {views.map((view) => (
            <TabsContent key={view.id} value={view.id}>
              {status === 'loading'
                ? <IncidentGridMessage role="status" icon={<LoaderCircleIcon className="animate-spin" />} title="Loading incidents" />
                : (
                  <IncidentGrid incidents={byView.get(view.id) ?? []} metrics={metrics} timeFormat={view.timeFormat} onOpen={onOpen}
                    emptyTitle={view.emptyTitle} emptyDescription={view.emptyDescription} />
                )}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </section>
  );
}
