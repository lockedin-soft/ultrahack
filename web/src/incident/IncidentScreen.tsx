import { useState } from 'react';
import { Activity, Clock3, GitBranch, ListChecks, MapPin, Network, Users, Workflow } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ComparisonEntry } from '@/overview/ComparisonCards';
import { IncidentOverview } from './IncidentOverview';
import { RecordList, type RecordEntry } from './RecordList';
import { SiteDiagram, type DiagramStage } from './SiteDiagram';
import { formatTime, TimelineLog, type LogEntry } from './TimelineLog';

export type IncidentData = {
  id: string;
  title: string;
  location: string;
  description: string;
  summary: string;
  start: string;
  timeZone: string;
  asOf: string;
  status: string;
  timeline: readonly LogEntry[];
  map: {
    scenarioId: string;
    assets: readonly { id: string; label: string; detail: string }[];
    circuits: readonly { id: string; label: string; status: string }[];
    labels: { network: string; assets: string };
  };
  site: { title: string; stages: readonly DiagramStage[] };
  actions: readonly RecordEntry[];
  people: readonly RecordEntry[];
  conflicts: readonly RecordEntry[];
  overview: {
    source: string;
    priorityActionIds: readonly string[];
    teams: readonly RecordEntry[];
    mapEvidence: Readonly<Record<string, readonly ComparisonEntry[]>>;
  };
  labels: {
    tabs: string;
    overview: string;
    highlights: string;
    attention: string;
    otherWork: string;
    teams: string;
    gridMap: string;
    viewMap: string;
    emptyAttention: string;
    mapSelectionHint: string;
    site: string;
    actions: string;
    people: string;
    conflicts: string;
    elapsed: string;
    started: string;
    emptyActions: string;
    emptyPeople: string;
    emptyConflicts: string;
    timeline: { timeline: string; log: string; filter: string; playhead: string; empty: string };
  };
};

export function IncidentScreen({ incident, selectedAsset, onAssetSelect }: {
  incident: IncidentData;
  selectedAsset?: string;
  onAssetSelect: (id: string | undefined) => void;
}) {
  const [selectedNode, setSelectedNode] = useState<string>();
  const { labels } = incident;
  const seconds = Math.max(0, Math.floor((Date.parse(incident.asOf) - Date.parse(incident.start)) / 1000));
  const elapsed = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0')).join(':');
  const sections = [
    { id: 'overview', label: labels.overview, icon: Network },
    { id: 'timeline', label: labels.timeline.timeline, icon: Activity },
    { id: 'actions', label: labels.actions, icon: ListChecks, count: incident.actions.length },
    { id: 'people', label: labels.people, icon: Users },
    { id: 'site', label: labels.site, icon: Workflow },
    { id: 'conflicts', label: labels.conflicts, icon: GitBranch, count: incident.conflicts.length },
  ];

  return (
    <article aria-labelledby="incident-title" className="border-t bg-background">
      <header className="mx-auto grid max-w-7xl gap-5 px-4 py-6 narrow:px-8 compact:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">{incident.id}</span>
            <Badge variant="outline" shape="square">{incident.status}</Badge>
          </div>
          <h1 id="incident-title" className="mt-2 font-heading text-display tracking-tighter">{incident.title}</h1>
          <p className="mt-2 flex items-center gap-1.5 text-ui text-muted-foreground">
            <MapPin aria-hidden="true" className="size-4 text-primary" />{incident.location}
          </p>
          <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{incident.description}</p>
        </div>
        <dl className="w-fit self-start rounded-lg border bg-card px-4 py-3">
          <dt className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock3 aria-hidden="true" className="size-4 text-primary" />{labels.elapsed}
          </dt>
          <dd className="mt-1 font-heading text-display tracking-wide tabular-nums">{elapsed}</dd>
          <div className="mt-2 flex gap-2 text-xs">
            <dt className="text-muted-foreground">{labels.started}</dt>
            <dd><time dateTime={incident.start}>{formatTime(incident.start, incident.timeZone, true)}</time></dd>
          </div>
        </dl>
      </header>

      <Tabs defaultValue="overview" className="mx-auto max-w-7xl gap-4 px-4 pb-8 narrow:px-8">
        <div className="overflow-x-auto border-b pb-2">
          <TabsList aria-label={labels.tabs} variant="line" className="w-max">
            {sections.map(({ id, label, icon: Icon, count }) => (
              <TabsTrigger key={id} value={id} className="px-3 data-active:text-primary">
                <Icon aria-hidden="true" />{label}
                {count !== undefined && <Badge variant={id === 'conflicts' ? 'conflict-count' : 'count'} size="sm">{count}</Badge>}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="overview">
          <IncidentOverview incident={incident} selectedAsset={selectedAsset} onAssetSelect={onAssetSelect} />
        </TabsContent>
        <TabsContent value="timeline">
          <TimelineLog entries={incident.timeline} start={incident.start} end={incident.asOf} timeZone={incident.timeZone} labels={labels.timeline} />
        </TabsContent>
        <TabsContent value="site">
          <SiteDiagram title={incident.site.title} stages={incident.site.stages} selected={selectedNode} onSelect={setSelectedNode} />
        </TabsContent>
        <TabsContent value="actions" className="rounded-lg border bg-card">
          <RecordList entries={incident.actions} emptyLabel={labels.emptyActions} />
        </TabsContent>
        <TabsContent value="people" className="rounded-lg border bg-card">
          <RecordList entries={incident.people} emptyLabel={labels.emptyPeople} />
        </TabsContent>
        <TabsContent value="conflicts" className="rounded-lg border bg-card">
          <RecordList entries={incident.conflicts} emptyLabel={labels.emptyConflicts} />
        </TabsContent>
      </Tabs>
    </article>
  );
}
