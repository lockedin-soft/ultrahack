import { lazy, Suspense } from 'react';
import { ChartBar, ChevronDown, Clock3, Columns2, Gauge, List, Map as MapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { seconds } from '@/incident/model';
import { createTimelineTimeFormat, type TimelineTimeFormat } from '@/incident/timeline-time';
import type { AnalysisRow, AnalysisView } from './analysis-api';
import { BarChart, displayValue, MetricCards, ReplayComparison } from './MeasureViews';
import { ReferenceButton, type OpenReference } from './References';

const viewIcons = {
  map: MapIcon, timeline: Clock3, table: List,
  metrics: Gauge, bar_chart: ChartBar, comparison: Columns2,
};
const MapView = lazy(() => import('./MapView').then((module) => ({ default: module.MapView })));

function EvidenceRow({ row, onReference, format }: { row: AnalysisRow; onReference: OpenReference; format: TimelineTimeFormat }) {
  const source = row.source;
  const reported = row.available_at && row.available_at !== row.at ? seconds(row.available_at) : NaN;
  const asOf = row.as_of && row.as_of !== row.at ? seconds(row.as_of) : NaN;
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
      {(source?.quote || source?.path || source?.locator || Number.isFinite(reported) || Number.isFinite(asOf)) && (
        <Collapsible className="group/evidence">
          <CollapsibleTrigger asChild>
            <Button size="sm" variant="ghost" className="px-0 text-ui text-text-secondary">
              Report details <ChevronDown className="transition-transform group-data-[state=open]/evidence:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-1 text-ui wrap-anywhere text-text-secondary">
            {Number.isFinite(reported) && <p>Reported {format(reported, reported % 60 !== 0)}</p>}
            {Number.isFinite(asOf) && <p>As of {format(asOf, asOf % 60 !== 0)}</p>}
            {source?.quote && <blockquote className="border-l pl-2 whitespace-pre-wrap">{source.quote}</blockquote>}
            {(source?.path || source?.locator) && <p>{[source.path?.split('/').at(-1), source.locator].filter(Boolean).join(' · ')}</p>}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

export function ResultView({ view, onReference }: { view: AnalysisView; onReference: OpenReference }) {
  const Icon = viewIcons[view.kind];
  const timestamps = view.rows.flatMap(({ at, available_at, as_of }) => [at, available_at, as_of])
    .filter((timestamp): timestamp is string => Boolean(timestamp && Number.isFinite(seconds(timestamp))))
    .sort((a, b) => seconds(a) - seconds(b));
  const first = timestamps[0] ?? '00:00';
  const format = createTimelineTimeFormat(first, timestamps.at(-1) ?? first, 'Europe/Brussels');
  const occurred = (row: AnalysisRow) => row.at ? seconds(row.at) : NaN;
  const order = (row: AnalysisRow) => Number.isFinite(occurred(row)) ? occurred(row) : Infinity;
  const rows = view.kind === 'timeline' ? [...view.rows].sort((a, b) => order(a) - order(b)) : view.rows;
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
            {rows.map((row) => {
              const time = occurred(row);
              return (
                <li key={row.id} className="grid gap-2 py-2 narrow:grid-cols-[minmax(--spacing(14),max-content)_minmax(0,1fr)] narrow:gap-3">
                  <div className="t text-ui text-text-secondary">
                    {Number.isFinite(time) && <time dateTime={row.at}>{format(time, time % 60 !== 0)}</time>}
                  </div>
                  <EvidenceRow row={row} onReference={onReference} format={format} />
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
