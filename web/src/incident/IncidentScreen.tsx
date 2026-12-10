import { useState, type ReactNode } from 'react';
import { GitFork, History, LayoutGrid, ListChecks, Map as MapIcon, Network, Users, Workflow } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { ActionList } from './ActionList';
import { ConflictList } from './ConflictList';
import { IncidentHeader } from './IncidentHeader';
import { IncidentMap } from './IncidentMap';
import type { IncidentMapData } from './incident-map';
import { conflictsAt, isOpen, known, openActions, seconds, type Crisis, type Incident } from './model';
import { PeopleList } from './PeopleList';
import { PreviewTile } from './PreviewTile';
import { SiteDiagram } from './SiteDiagram';
import { TimelineLog } from './TimelineLog';

/* On wide screens: map 2 : actions 3 : people 2 (≈ 28% · 43% · 28%) in the first row; the site over the first two columns and the conflicts in the third. */
const GRID = 'grid gap-3 compact:grid-cols-2 full:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,2fr)]';
const ROW_ONE = 'full:h-[--spacing(124)]';

export function IncidentScreen({ crisis, incident, map, now, clock, onBack, onOpenMap, onSeek, onScrubStart }: {
  crisis: Crisis;
  incident: Incident;
  map: IncidentMapData;
  now: number;
  /** The crisis clock control, shown in the sticky bar. */
  clock: ReactNode;
  onBack: () => void;
  onOpenMap: () => void;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
}) {
  const [mapSelection, setMapSelection] = useState<string>();
  const [siteSelection, setSiteSelection] = useState<string>();
  const actions = openActions(incident.actions, now);
  const waiting = actions.filter(isOpen).length;
  const people = incident.people.filter(({ firstAt }) => known(firstAt, now));
  const teams = new Set(people.map(({ team }) => team)).size;
  const conflicts = conflictsAt(incident.conflicts, now);
  const facts = incident.log.filter(({ at }) => known(at, now)).length;
  const ownMap = incident.mapAssets.length > 0;
  const mapMeta = ownMap
    ? `${map.lines.length} circuits · ${map.stations.filter(({ state }) => state !== 'endpoint').length} stations`
    : 'No grid assets: whole crisis shown';
  const site = incident.site;
  const schematic = site
    ? <SiteDiagram site={site} now={now} selected={siteSelection} onSelect={setSiteSelection} />
    : <p className="p-1 text-muted-foreground">No site diagram is available.</p>;

  return (
    <article aria-labelledby="incident-title" className="font-display-scope flex min-h-full flex-col bg-background">
      <IncidentHeader incident={incident} crisisTitle={crisis.title} now={now} onBack={onBack} />

      <Tabs defaultValue="overview" className="flex-1 gap-0">
        <div className="sticky top-0 z-(--z-sticky) flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-background px-4 py-2 narrow:px-6">
          <TabsList aria-label="Incident views" variant="line">
            <TabsTrigger value="overview" className="px-3 data-active:text-primary"><LayoutGrid aria-hidden="true" />Overview</TabsTrigger>
            <TabsTrigger value="timeline" className="px-3 data-active:text-primary">
              <History aria-hidden="true" />Timeline and log<Badge variant="count" size="sm">{facts}</Badge>
            </TabsTrigger>
          </TabsList>
          <div className="min-w-0 flex-1 basis-96">{clock}</div>
        </div>

        <TabsContent value="overview" className="px-4 py-4 narrow:px-6">
          <div className={GRID}>
            <PreviewTile id="tile-map" title="Map" icon={Network} meta={mapMeta} flush
              className={cn('order-1 h-[--spacing(96)]', ROW_ONE)}
              action={<Button size="icon-sm" variant="ghost" aria-label="Open on the live map" onClick={onOpenMap}><MapIcon /></Button>}
              expanded={<div className="h-full min-h-[--spacing(150)]"><IncidentMap data={map} label={`Map of ${incident.title}`} selected={mapSelection} onSelect={setMapSelection} /></div>}>
              <IncidentMap data={map} compact label={`Map of ${incident.title}, preview`} />
            </PreviewTile>

            <PreviewTile id="tile-actions" title="Open actions" icon={ListChecks} count={actions.length} meta={waiting ? `${waiting} still open` : undefined}
              className={cn('order-3 max-h-[--spacing(124)] compact:col-span-2 full:order-2 full:col-span-1 full:max-h-none', ROW_ONE)}
              expanded={<div className="p-4"><ActionList actions={actions} now={now} /></div>}>
              {actions.length ? <ActionList actions={actions} now={now} /> : <p className="p-1 text-muted-foreground">No open actions at this time.</p>}
            </PreviewTile>

            <PreviewTile id="tile-people" title="People involved" icon={Users} count={people.length} meta={`${teams} teams`}
              className={cn('order-2 max-h-[--spacing(124)] full:order-3 full:max-h-none', ROW_ONE)}
              expanded={<div className="p-4"><PeopleList people={people} /></div>}>
              <PeopleList people={people} />
            </PreviewTile>

            <PreviewTile id="tile-site" title={site?.title ?? 'Site diagram'} icon={Workflow} meta={site ? 'Schematic' : undefined}
              className="order-4 compact:col-span-2 full:col-span-2"
              expanded={<div className="p-5">{schematic}</div>}>
              <div className="p-1">{schematic}</div>
            </PreviewTile>

            <PreviewTile id="tile-conflicts" title="Conflicts" icon={GitFork} count={conflicts.open.length} countVariant="conflict-count"
              meta={conflicts.settled.length ? `${conflicts.settled.length} settled` : 'Two sources disagree'}
              className="order-5 max-h-[--spacing(160)] compact:col-span-2 full:col-span-1 full:max-h-none"
              expanded={<div className="p-4"><ConflictList conflicts={incident.conflicts} now={now} open /></div>}>
              <ConflictList conflicts={incident.conflicts} now={now} />
            </PreviewTile>
          </div>
        </TabsContent>

        <TabsContent value="timeline" className="px-4 py-4 narrow:px-6">
          <TimelineLog entries={incident.log} phases={incident.phases} start={seconds(crisis.start)} end={seconds(crisis.end)} now={now} onSeek={onSeek} onScrubStart={onScrubStart} />
        </TabsContent>
      </Tabs>
    </article>
  );
}
