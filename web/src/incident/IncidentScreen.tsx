import { useState, type ReactNode } from 'react';
import { GitFork, ListChecks, Map as MapIcon, Users, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ActionList } from './ActionList';
import { ConflictList } from './ConflictList';
import { IncidentHeader } from './IncidentHeader';
import { IncidentMap } from './IncidentMap';
import type { IncidentMapData } from './incident-map';
import { conflictsAt, known, openActions, seconds, type Crisis, type Incident } from './model';
import { PeopleList } from './PeopleList';
import { PreviewTile } from './PreviewTile';
import { SiteDiagram } from './SiteDiagram';
import { TimelineLog } from './TimelineLog';
import { actionTeam, teamLabel } from './teams';
import { createTimelineTimeFormat } from './timeline-time';

const ALL_TEAMS = ':all';

export function IncidentScreen({ crisis, incident, loading, failed, map, now, clock, onBack, onOpenMap, onSeek, onScrubStart }: {
  crisis: Crisis;
  incident?: Incident;
  loading: boolean;
  failed: boolean;
  map: IncidentMapData;
  now: number;
  clock: ReactNode;
  onBack: () => void;
  onOpenMap: () => void;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
}) {
  const [mapSelection, setMapSelection] = useState<string>();
  const [siteSelection, setSiteSelection] = useState<string>();
  const [team, setTeam] = useState(ALL_TEAMS);
  const [view, setView] = useState('overview');
  const unavailable = <p role="status" className="text-sm text-text-secondary">{loading ? 'Loading incident…' : failed
    ? 'Incident reports are unavailable.' : 'No report for this incident at this replay time.'}</p>;
  const actions = openActions(incident?.actions ?? [], now);
  const people = incident?.people.filter(({ firstAt }) => known(firstAt, now)) ?? [];
  const rosterTeams = new Set(people.map((person) => person.team).filter((name) => name !== 'Team not recorded'));
  const teams = new Set(rosterTeams);
  for (const action of actions) {
    const ownerTeam = actionTeam(action.owner, rosterTeams);
    if (ownerTeam) teams.add(ownerTeam);
  }
  for (const entry of incident?.log ?? []) {
    if (entry.team && known(entry.at, now)) teams.add(entry.team);
  }
  if (team !== ALL_TEAMS) teams.add(team);
  const teamOptions = [...teams].sort((a, b) => teamLabel(a).localeCompare(teamLabel(b)));
  const selectedTeam = team === ALL_TEAMS ? undefined : team;
  const shownPeople = selectedTeam ? people.filter((person) => person.team === selectedTeam) : people;
  const shownActions = selectedTeam
    ? actions.filter((action) => actionTeam(action.owner, rosterTeams) === selectedTeam)
    : actions;
  const actionList = <ActionList actions={shownActions} now={now}
    emptyMessage={selectedTeam ? 'No open actions for this team at this replay time.' : undefined} />;
  const conflicts = conflictsAt(incident?.conflicts ?? [], now);
  const site = incident?.site;
  const equipmentFirst = incident?.kind === 'substation' && Boolean(site);
  const hasIncidentMap = Boolean(incident?.mapAssets.length);
  const hasConflicts = conflicts.open.length > 0 || conflicts.settled.length > 0;
  const mapInSidebar = !hasIncidentMap && Boolean(site || actions.length || hasConflicts);
  const mapLabel = hasIncidentMap && incident ? `Map of ${incident.title}` : 'Crisis grid map';
  const schematic = site && (
    <PreviewTile id="tile-site" title={equipmentFirst ? 'Equipment' : site.title} icon={Workflow}
      expanded={<div className="p-5"><SiteDiagram site={site} now={now} selected={siteSelection} onSelect={setSiteSelection} /></div>}>
      <SiteDiagram site={site} now={now} selected={siteSelection} onSelect={setSiteSelection} compact />
    </PreviewTile>
  );
  const mapPreview = (
    <PreviewTile id="tile-map" title={hasIncidentMap ? 'Map' : 'Crisis grid map'} icon={MapIcon} hideTitle={hasIncidentMap} flush
      action={<Button variant="ghost" size="sm" onClick={onOpenMap}><MapIcon />Open map</Button>}
      expanded={<div className="size-full"><IncidentMap data={map} label={mapLabel} selected={mapSelection} onSelect={setMapSelection} /></div>}>
      <div className={mapInSidebar || equipmentFirst ? 'h-56' : 'h-64'}>
        <IncidentMap data={map} label={mapLabel} selected={mapSelection} onSelect={setMapSelection} />
      </div>
    </PreviewTile>
  );
  const conflictPanel = incident && hasConflicts && (
    <PreviewTile id="tile-conflicts" title="Conflicts" icon={GitFork}
      expanded={<div className="p-4"><ConflictList conflicts={incident.conflicts} now={now} open /></div>}>
      <ConflictList conflicts={incident.conflicts} now={now} />
    </PreviewTile>
  );
  const formatTime = createTimelineTimeFormat(crisis.start, crisis.end, crisis.timeZone);

  return (
    <article aria-labelledby={incident ? 'incident-title' : undefined} aria-label={incident ? undefined : 'Incident detail'}
      className="min-h-full bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-8 narrow:px-6">
        {incident ? <IncidentHeader incident={incident} now={now} onBack={onBack} /> : (
          <div className="py-2"><Button variant="ghost" size="sm" onClick={onBack}>Back to dashboard</Button></div>
        )}
        <Tabs value={view} onValueChange={setView} className="gap-0">
          <div className="sticky top-0 z-(--z-sticky) grid items-start gap-2 border-b bg-background pt-1 pb-2 narrow:grid-cols-[minmax(0,1fr)_minmax(0,--spacing(116))]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <TabsList aria-label="Incident views" variant="line" className="self-center">
                <TabsTrigger value="overview" className="px-3 data-active:text-primary">Overview</TabsTrigger>
                <TabsTrigger value="timeline" className="px-3 data-active:text-primary">Incident timeline</TabsTrigger>
              </TabsList>
              {teamOptions.length > 0 && (
                <Select value={team} onValueChange={setTeam}>
                  <SelectTrigger aria-label="Filter by team" className="max-w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value={ALL_TEAMS}>All teams</SelectItem>
                    {teamOptions.map((option) => (
                      <SelectItem key={option} value={option}>{teamLabel(option)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="min-w-0 rounded-md border bg-card px-3 py-1 narrow:px-4">{clock}</div>
          </div>
          <TabsContent value="overview" className="pt-4">
            {incident ? <div className="grid items-start gap-4 compact:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <div className="grid min-w-0 gap-4">
                {(actions.length > 0 || selectedTeam) && (
                  <PreviewTile id="tile-actions" title="Open actions" icon={ListChecks} count={shownActions.length}
                    expanded={<div className="p-4">{actionList}</div>}>
                    {actionList}
                  </PreviewTile>
                )}
                {conflicts.open.length > 0 && conflictPanel}
                {equipmentFirst && schematic}
                {!mapInSidebar && mapPreview}
                {!equipmentFirst && schematic}
                {conflicts.open.length === 0 && conflictPanel}
              </div>
              <aside className="grid min-w-0 gap-4" aria-label="Incident people and context">
                <PreviewTile id="tile-people" title="People" icon={Users} count={selectedTeam ? shownPeople.length : people.length || undefined}>
                  <PeopleList people={shownPeople}
                    emptyMessage={selectedTeam ? 'No people from this team recorded at this replay time.' : undefined} />
                </PreviewTile>
                {mapInSidebar && mapPreview}
              </aside>
            </div> : unavailable}
          </TabsContent>
          <TabsContent value="timeline" className="pt-4">
            {incident ? <TimelineLog entries={incident.log} phases={incident.phases} start={seconds(crisis.start)} end={seconds(crisis.end)}
              now={now} team={selectedTeam} onSeek={onSeek} onScrubStart={onScrubStart} formatTime={formatTime} /> : unavailable}
          </TabsContent>
        </Tabs>
      </div>
    </article>
  );
}
