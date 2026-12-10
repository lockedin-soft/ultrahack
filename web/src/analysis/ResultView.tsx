import { lazy, Suspense } from 'react';
import { ChartBar, Clock3, Columns2, Gauge, List, Map as MapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { reportTime } from '@/map/winter-storm-facts';
import type { AnalysisRow, AnalysisView } from './analysis-api';
import { BarChart, displayValue, MetricCards, ReplayComparison } from './MeasureViews';
import { ReferenceButton, type OpenReference } from './References';

const viewIcons = {
  map: MapIcon, timeline: Clock3, table: List,
  metrics: Gauge, bar_chart: ChartBar, comparison: Columns2,
};
const MapView = lazy(() => import('./MapView').then((module) => ({ default: module.MapView })));

function EvidenceRow({ row, onReference }: { row: AnalysisRow; onReference: OpenReference }) {
  const source = row.source;
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <strong className="font-medium text-foreground">{row.label}</strong>
        {row.value !== undefined && <span className="text-ui text-foreground">{displayValue(row)}</span>}
        {row.conflicts?.some(({ resolved }) => !resolved) && <Badge variant="outline" className="text-iq-conflict">Disputed</Badge>}
        {row.retracted_at && <Badge variant="outline">Retracted</Badge>}
        <ReferenceButton id={row.id} onReference={onReference} />
      </div>
      {(row.detail || row.scope) && <p className="text-ui text-muted-foreground">{[row.detail, row.scope].filter(Boolean).join(' · ')}</p>}
      {source?.quote && <blockquote className="whitespace-pre-wrap break-words border-l pl-2 text-ui text-text-secondary">{source.quote}</blockquote>}
      {(source?.path || source?.locator) && <p className="break-all text-2xs text-muted-foreground">{[source.path?.split('/').at(-1), source.locator].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

export function ResultView({ view, onReference }: { view: AnalysisView; onReference: OpenReference }) {
  const Icon = viewIcons[view.kind];
  const rows = view.kind === 'timeline' ? [...view.rows].sort((a, b) => Date.parse(a.at ?? '') - Date.parse(b.at ?? '')) : view.rows;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2"><Icon aria-hidden="true" className="size-4 text-muted-foreground" />{view.title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {view.kind === 'map' && (
          <div className="grid gap-3">
            <Suspense fallback={<p role="status" className="text-ui text-muted-foreground">Loading grid map…</p>}>
              <MapView rows={rows} title={view.title} />
            </Suspense>
            <ul aria-label="Map references" className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {rows.map((row) => (
                <li key={row.id} className="inline-flex max-w-full items-baseline gap-1">
                  <span className="break-words text-muted-foreground">{row.label}</span>
                  <ReferenceButton id={row.id} onReference={onReference} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {view.kind === 'metrics' && <MetricCards rows={rows} onReference={onReference} />}
        {view.kind === 'bar_chart' && <BarChart rows={rows} title={view.title} onReference={onReference} />}
        {view.kind === 'comparison' && <ReplayComparison rows={rows} title={view.title} onReference={onReference} />}
        {(view.kind === 'table' || view.kind === 'timeline') && (
          <ul className="divide-y border-y" aria-label={view.title}>
            {rows.map((row) => (
              <li key={row.id} className="grid gap-1 py-2 narrow:grid-cols-6 narrow:gap-3">
                <div className="text-xs tabular-nums text-muted-foreground">
                  {row.at && <time dateTime={row.at}>{reportTime(row.at)}</time>}
                  {row.available_at && row.available_at !== row.at && <span className="block">Reported {reportTime(row.available_at)}</span>}
                  {row.as_of && row.as_of !== row.at && <span className="block">As of {reportTime(row.as_of)}</span>}
                </div>
                <div className="min-w-0 narrow:col-span-5"><EvidenceRow row={row} onReference={onReference} /></div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
