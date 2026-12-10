import { useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ComparisonCards } from '@/overview/ComparisonCards';
import { ExpandableRow } from '@/overview/ExpandableRow';
import { BelgiumGridMap, gridScenarios } from '@/map/BelgiumGridMap';
import { minutes } from '@/map/grid-adapter';
import type { IncidentData } from './IncidentScreen';
import type { RecordEntry } from './RecordList';

function OverviewCard({ title, className, children, actions }: {
  title: string;
  className?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle role="heading" aria-level={2}>{title}</CardTitle></CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-2">{children}</CardContent>
      {actions && <CardFooter className="flex-wrap gap-2">{actions}</CardFooter>}
    </Card>
  );
}

export function IncidentOverview({ incident, selectedAsset, onAssetSelect }: {
  incident: IncidentData;
  selectedAsset?: string;
  onAssetSelect: (id: string | undefined) => void;
}) {
  const { labels, overview } = incident;
  const [expanded, setExpanded] = useState<string>();
  const mapHeading = useRef<HTMLHeadingElement>(null);
  const attention = [...incident.conflicts, ...incident.actions.filter(({ id }) => overview.priorityActionIds.includes(id))];
  const otherWork = incident.actions.filter(({ id }) => !overview.priorityActionIds.includes(id));
  const asset = incident.map.assets.find(({ id }) => id === selectedAsset);
  const circuit = incident.map.circuits.find(({ id }) => id === selectedAsset);
  const scenario = gridScenarios.find(({ id }) => id === incident.map.scenarioId) ?? gridScenarios[0];
  const snapshotTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: incident.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(incident.asOf));
  const mapEvidence = selectedAsset ? overview.mapEvidence[selectedAsset] : undefined;

  function rows(entries: readonly RecordEntry[], group: string, emptyLabel: string) {
    return entries.length ? (
      <ul className="grid gap-2">
        {entries.map((entry) => {
          const key = group + ':' + entry.id;
          return (
            <ExpandableRow key={key} title={entry.title.replaceAll(' · ', ', ')} meta={group} status={entry.status}
              attention={entry.variant === 'conflict'} summary={entry.detail} open={expanded === key}
              onToggle={() => setExpanded(expanded === key ? undefined : key)}>
              {entry.evidence?.length ? (
                <ul className="list-disc space-y-1 pl-4 text-sm">
                  {entry.evidence.map((line) => <li key={line}>{line}</li>)}
                </ul>
              ) : <p className="text-sm">{entry.detail}</p>}
            </ExpandableRow>
          );
        })}
      </ul>
    ) : <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  return (
    <div className="overview-layout grid items-start gap-3">
      <OverviewCard title={labels.highlights} className="col-span-full"
        actions={<Button variant="outline" size="sm" onClick={() => mapHeading.current?.focus()}>{labels.viewMap}</Button>}>
        <Badge variant="outline" shape="square">{incident.status}</Badge>
        <p className="text-lg">{incident.summary}</p>
        <p className="text-sm text-muted-foreground">{overview.source}</p>
      </OverviewCard>
      <OverviewCard title={labels.attention} className="overview-attention border-t-2 border-t-primary">
        {rows(attention, labels.attention, labels.emptyAttention)}
      </OverviewCard>
      <OverviewCard title={labels.otherWork} className="overview-work">
        {rows(otherWork, labels.actions, labels.emptyActions)}
      </OverviewCard>
      <OverviewCard title={labels.teams} className="overview-teams">
        {rows(overview.teams, labels.teams, labels.emptyPeople)}
      </OverviewCard>
      <Card className="col-span-full">
        <CardHeader>
          <h2 className="scroll-mt-4 font-medium" ref={mapHeading} tabIndex={-1}>{labels.gridMap}</h2>
        </CardHeader>
        <CardContent className="overview-map-layout grid items-start gap-3">
          <div className="min-w-0 overflow-hidden rounded-lg border bg-background">
            <div className="h-96">
              <BelgiumGridMap scenario={scenario} minute={minutes(snapshotTime)}
                selectedId={selectedAsset} selectedCircuit={circuit?.id} onSelect={onAssetSelect} />
            </div>
            <div aria-label={incident.map.labels.network} className="flex flex-wrap gap-1 border-t p-2">
              {incident.map.circuits.map(({ id, label, status }) => (
                <Button key={id} size="xs" variant="outline" aria-label={`${label}, ${status}`}
                  aria-pressed={selectedAsset === id} onClick={() => onAssetSelect(id)}>{label}</Button>
              ))}
            </div>
            <div aria-label={incident.map.labels.assets} className="flex flex-wrap gap-1 border-t p-2">
              {incident.map.assets.map(({ id, label }) => (
                <Button key={id} size="xs" variant="ghost" aria-pressed={selectedAsset === id}
                  onClick={() => onAssetSelect(id)}>{label}</Button>
              ))}
            </div>
          </div>
          <div className="grid min-w-0 gap-2">
            {asset || circuit ? (
              <>
                <h3 className="font-medium">{asset?.label ?? circuit?.label}</h3>
                <p className="text-sm text-muted-foreground">{asset?.detail ?? circuit?.status}</p>
                {mapEvidence && <ComparisonCards entries={mapEvidence} />}
              </>
            ) : !selectedAsset && <p className="text-sm text-muted-foreground">{labels.mapSelectionHint}</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
