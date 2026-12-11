import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCheck, ChevronDown, ChevronRight, GitFork, Mail, Map as MapIcon, Maximize, Minimize, Newspaper, Phone, Search, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Pressable } from '@/components/ui/pressable';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup, useResizableLayout } from '@/components/ui/resizable';
import { cn } from '@/lib/utils';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import {
  clockOf, conflictsAt, figureAt, isOpen, known, openActions, phaseAt, seconds, SEVERITY, solved, waited, type Crisis, type ExternalMessage,
} from '@/incident/model';
import { useReviews } from '@/incident/review-context';
import { IncidentCard } from './IncidentCard';
import { useLastSeen } from './use-last-seen';

/** At least this many facts show, the new ones always. */
const FACTS = 8;
const INCIDENTS_PER_PAGE = 6;
const ATTENTION_PREVIEW = 4;
const ATTENTION_ROW = 'grid min-w-0 w-full grid-cols-[minmax(0,1fr)_auto_--spacing(4)] items-baseline gap-x-2 gap-y-1 px-3 py-2 text-left';
const TEAM_BACKGROUNDS = new Map([
  ['CCNO', 'bg-(--team-ccno)'],
  ['CCP', 'bg-(--team-ccp)'],
  ['IT', 'bg-(--team-it)'],
]);
const DEFAULT_COLUMNS = { 'dashboard-incidents': 58, 'dashboard-details': 42 };
const EXTERNAL: Record<ExternalMessage['kind'], { icon: LucideIcon; label: string }> = {
  release: { icon: Newspaper, label: 'Press release' },
  statement: { icon: Mail, label: 'Statement' },
  answer: { icon: Phone, label: 'Answer' },
};

function DashboardColumns({ incidents, details }: { incidents: ReactNode; details: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [canResize, setCanResize] = useState(false);
  const layout = useResizableLayout({ id: 'axiom.dashboard.columns.v1', onlySaveAfterUserInteractions: true });

  useEffect(() => {
    const root = getComputedStyle(document.documentElement);
    const breakpoint = parseFloat(root.getPropertyValue('--breakpoint-compact')) * parseFloat(root.fontSize);
    const observer = new ResizeObserver(([entry]) => setCanResize(entry.contentRect.width >= breakpoint));
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} className="min-w-0">
      {canResize ? (
        <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout ?? DEFAULT_COLUMNS}
          onLayoutChanged={layout.onLayoutChanged}>
          <ResizablePanel id="dashboard-incidents" minSize="45%" collapsible>{incidents}</ResizablePanel>
          <ResizableHandle withHandle aria-label="Resize dashboard columns" />
          <ResizablePanel id="dashboard-details" minSize="34%" collapsible>{details}</ResizablePanel>
        </ResizablePanelGroup>
      ) : <div className="grid gap-4">{incidents}{details}</div>}
    </div>
  );
}

/** The crisis overview at the replay clock, with incident updates and items that need attention. */
export function Dashboard({ crisis, crisisMap, now, clock, reportMinute, reportStatus, incidentStatus, reportedOut, onOpen, onOpenMap }: {
  crisis: Crisis;
  crisisMap: IncidentMapData;
  now: number;
  clock: ReactNode;
  reportMinute?: number;
  reportStatus: 'loading' | 'unavailable' | 'ready';
  incidentStatus: 'loading' | 'unavailable' | 'ready';
  reportedOut?: number;
  onOpen: (id: string) => void;
  onOpenMap: () => void;
}) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [attentionExpanded, setAttentionExpanded] = useState(false);
  const [fullWidth, setFullWidth] = useState(false);
  const live = crisis.incidents.filter((incident) => phaseAt(incident.phases, now));
  const open = live.filter((incident) => !solved(incident, now))
    .sort((a, b) => SEVERITY[phaseAt(a.phases, now)!.state] - SEVERITY[phaseAt(b.phases, now)!.state] || a.number - b.number);
  const closed = live.filter((incident) => solved(incident, now));
  const needle = query.trim().toLowerCase();
  const matches = ({ title, location }: { title: string; location?: string }) =>
    !needle || [title, location].some((value) => value?.toLowerCase().includes(needle));
  const matchingOpen = open.filter(matches);
  const matchingClosed = closed.filter(matches);
  const out = reportedOut ?? 0;
  const assetNote = reportMinute === undefined ? 'Awaiting reports'
    : reportMinute === Math.floor(now / 60) ? `${out} reported out` : `Reports at ${clockOf(reportMinute * 60)}`;
  const { openConflict } = useReviews();
  const linkedConflicts = crisis.incidents.flatMap((incident) =>
    conflictsAt(incident.conflicts, now).open.map((conflict) => ({ conflict, incident })));
  const unlinkedConflicts = conflictsAt(crisis.conflicts, now).open.map((conflict) => ({
    conflict, incident: undefined,
  }));
  const conflicts = [...new Map([...linkedConflicts, ...unlinkedConflicts].map((item) => [item.conflict.id, item])).values()];
  const waiting = [...crisis.incidents.flatMap((incident) => openActions(incident.actions, now).filter(isOpen).map((action) => ({ action, incident })) ),
    ...openActions(crisis.actions, now).filter(isOpen).map((action) => ({ action, incident: undefined }))]
    .sort((a, b) => seconds(a.action.at) - seconds(b.action.at));
  const attentionCount = conflicts.length + waiting.length;
  const visibleConflicts = attentionExpanded ? conflicts : conflicts.slice(0, ATTENTION_PREVIEW);
  const visibleActions = attentionExpanded ? waiting : waiting.slice(0, ATTENTION_PREVIEW - visibleConflicts.length);
  const attentionUnavailable = incidentStatus === 'unavailable' || reportStatus === 'unavailable';
  const attentionReady = incidentStatus === 'ready' && reportStatus === 'ready';
  const { seen, markSeen } = useLastSeen(`axiom.dashboard.seen.${crisis.id}`, now);
  const isNew = (at: string) => seconds(at) > seen;
  const facts = crisis.log.filter(({ at }) => known(at, now));
  const fresh = facts.filter(({ at }) => isNew(at)).length;
  const latest = facts.slice(-Math.max(FACTS, fresh)).reverse();
  const external = crisis.external.filter(({ at }) => known(at, now)).reverse();
  const sent = external.filter(({ status }) => status === 'sent').length;
  const figure = (label: string) => {
    const match = crisis.figures.find((item) => item.label === label);
    return (match && figureAt(match, now)) ?? '—';
  };
  const mapFigures = ['Offshore lost', 'Imports', 'Load shedding'].flatMap((label) => {
    const value = figure(label);
    return value === '—' ? [] : [{ label, value }];
  });

  const kpis = [
    { label: 'Open incidents', value: incidentStatus === 'ready' ? String(open.length) : '—',
      note: incidentStatus === 'ready' ? `${closed.length} closed` : 'Awaiting incident reports', tone: open.length ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Assets out', value: reportMinute === undefined ? '—' : String(out), note: assetNote,
      showNote: reportMinute !== undefined && reportMinute !== Math.floor(now / 60), tone: out ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Customers without power', value: figure('Customers without power'),
      note: crisis.figures.find(({ label }) => label === 'Customers without power')?.note ?? 'No crisis-wide estimate reported', tone: 'text-foreground' },
    { label: 'Actions still open', value: incidentStatus === 'ready' ? String(waiting.length) : '—',
      note: incidentStatus === 'ready' ? 'No progress logged' : 'Awaiting incident reports', tone: waiting.length ? 'text-op-degraded-foreground' : 'text-foreground' },
  ];

  return (
    <div className="dashboard-dot-grid min-h-full bg-background">
      <div className={cn('mx-auto grid gap-4 px-4 pb-8 pt-5 narrow:px-6', !fullWidth && 'max-w-7xl')}>
        <header className="grid items-start gap-3 narrow:grid-cols-[minmax(0,1fr)_minmax(0,--spacing(124))]">
          <h1 className="min-w-0 pt-1.5 text-display font-semibold tracking-tighter">{crisis.title}</h1>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1 rounded-md border bg-card px-3 py-1 narrow:px-4">{clock}</div>
            <Button size="icon-sm" variant="outline" aria-pressed={fullWidth}
              aria-label="Full-width dashboard" title={fullWidth ? 'Use standard width' : 'Use full width'}
              onClick={() => setFullWidth((wide) => !wide)} className="mt-1 hidden compact:inline-flex">
              {fullWidth ? <Minimize /> : <Maximize />}
            </Button>
          </div>
        </header>
        <dl className="grid grid-cols-2 gap-y-1 border-y bg-background narrow:grid-cols-4 narrow:divide-x">
          {kpis.map(({ label, value, note, showNote, tone }) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
              <dt className="order-1 text-ui text-text-secondary">{label}</dt>
              <dd className={`t text-title font-semibold ${tone}`} title={note}>{value}</dd>
              {(value === '—' || showNote) && <dd className="order-2 text-ui text-text-secondary">{note}</dd>}
            </div>
          ))}
        </dl>

        <DashboardColumns incidents={
          <div className="grid min-w-0 gap-4">
            <section aria-labelledby="incidents" className="overflow-hidden rounded-md border bg-card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                <h2 id="incidents" className="text-base font-semibold">Incidents</h2>
                {live.length > 0 && (
                  <InputGroup className="w-full bg-background narrow:w-56">
                    <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
                    <InputGroupInput aria-label="Find an incident" placeholder="Find an incident…" value={query}
                      onChange={(event) => { setQuery(event.target.value); setExpanded(false); }} />
                  </InputGroup>
                )}
              </header>
              {matchingOpen.length ? (
                <ul id="open-incidents" aria-label="Open incidents" className="divide-y">
                  {(expanded ? matchingOpen : matchingOpen.slice(0, INCIDENTS_PER_PAGE)).map((incident) => (
                    <li key={incident.id}><IncidentCard incident={incident} now={now} onOpen={() => onOpen(incident.id)} /></li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-4 text-sm text-text-secondary" role="status">
                  {incidentStatus === 'loading' ? 'Loading incidents…' : incidentStatus === 'unavailable'
                    ? 'Incident reports are unavailable.' : needle ? 'No matching open incidents.' : `No incident open at ${clockOf(now)}.`}
                </p>
              )}
              {matchingOpen.length > INCIDENTS_PER_PAGE && (
                <div className="border-t px-2 py-1">
                  <Button size="sm" variant="ghost" aria-expanded={expanded} aria-controls="open-incidents" onClick={() => setExpanded(!expanded)}>
                    {expanded ? 'Show fewer' : `Show ${matchingOpen.length - INCIDENTS_PER_PAGE} more`}
                  </Button>
                </div>
              )}
              {matchingClosed.length > 0 && (
                <Collapsible key={needle ? 'filtered' : 'all'} defaultOpen={Boolean(needle)} className="group/closed border-t">
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" className="w-full justify-start gap-2 px-3 text-ui font-medium">
                      Closed incidents <span className="t text-text-secondary">{matchingClosed.length}</span>
                      <ChevronDown className="ml-auto transition-transform group-data-[state=open]/closed:rotate-180" />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ul aria-label="Closed incidents" className="divide-y border-t">
                      {matchingClosed.map((incident) => (
                        <li key={incident.id}><IncidentCard incident={incident} now={now} onOpen={() => onOpen(incident.id)} /></li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </section>

            <section aria-labelledby="latest" className="overflow-hidden rounded-md border bg-card">
              <header className="flex min-h-11 items-center gap-2 border-b py-1.5 pr-1.5 pl-3">
                <h2 id="latest" className="text-base font-semibold">Latest crisis updates</h2>
                {fresh > 0 && <Badge variant="notification" className="text-ui">{fresh} new</Badge>}
                {fresh > 0 && <Button size="sm" variant="ghost" className="ml-auto" onClick={markSeen}><CheckCheck />Mark seen</Button>}
              </header>
              <ol aria-labelledby="latest" tabIndex={0}
                className="max-h-[--spacing(160)] overflow-y-auto compact:h-72 compact:min-h-28 compact:resize-y">
                {!latest.length && <li className="px-3 py-3 text-ui text-muted-foreground">
                  {reportStatus === 'loading' ? 'Loading reports…' : reportStatus === 'unavailable' ? 'Reports are unavailable.' : 'No reports at this replay time.'}
                </li>}
                {latest.map((entry) => {
                  const isFresh = isNew(entry.at);
                  return (
                    <li key={entry.id} className={cn('relative grid grid-cols-[--spacing(10)_minmax(0,1fr)] gap-2 border-b px-3 py-2 last:border-b-0', isFresh && 'bg-primary/10')}>
                      {isFresh && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
                      <time className={cn('t text-ui', isFresh ? 'text-primary' : 'text-muted-foreground')}>{entry.at}</time>
                      <span className="grid gap-0.5">
                        <span className={cn('text-sm wrap-anywhere', isFresh ? 'text-foreground' : 'text-text-secondary')}>{entry.title}</span>
                        {isFresh && <span className="sr-only">New since you last looked</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

          </div>
        } details={
          <aside className="grid min-w-0 gap-4">
            <section aria-labelledby="attention" className="overflow-hidden rounded-md border bg-card">
              <header className="flex min-h-11 items-center gap-2 border-b px-3 py-2">
                <h2 id="attention" className="text-base font-semibold">Needs attention</h2>
                {attentionCount > 0 && <span className="t text-ui text-text-secondary">
                  {attentionCount}<span className="sr-only"> items</span>
                </span>}
              </header>
              <ul id="attention-items" className="divide-y divide-border">
                {visibleConflicts.map(({ conflict }) => (
                  <li key={conflict.id} className="bg-iq-conflict/5">
                    <Pressable onClick={() => openConflict(conflict.id)}
                      className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 px-3 py-2 text-left hover:bg-iq-conflict/10">
                      <GitFork aria-hidden="true" className="mt-0.5 size-4 text-iq-conflict" />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="text-sm font-medium wrap-anywhere text-iq-conflict">{conflict.property} conflict</span>
                        <span className="flex flex-wrap items-baseline gap-x-2 text-ui wrap-anywhere">
                          <span className="text-text-secondary">{conflict.subject}</span>
                          <span className="t">{conflict.reports[0].value} <span className="text-text-secondary">vs</span> {conflict.reports[1].value}</span>
                        </span>
                      </span>
                      <ChevronRight aria-hidden="true" className="mt-0.5 size-4 text-text-secondary" />
                    </Pressable>
                  </li>
                ))}
                {visibleActions.map(({ action, incident }) => {
                  const scope = incident?.title ?? (action.scope === 'crisis' ? 'Crisis-wide' : action.detail);
                  const content = <>
                    <span className="col-span-2 row-start-1 min-w-0 text-sm font-medium wrap-anywhere">{action.title}</span>
                    <span className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-ui wrap-anywhere">
                      <Badge variant="outline" shape="square" className={cn(
                        'h-auto max-w-full px-1.5 py-0 text-ui wrap-anywhere whitespace-normal text-text-secondary',
                        TEAM_BACKGROUNDS.get(action.owner) ?? 'bg-muted',
                      )}>
                        <span className="sr-only">Owner </span>{action.owner}
                      </Badge>
                      {scope && <span className="min-w-0 text-text-tertiary">{scope}</span>}
                    </span>
                    <span className="t col-start-2 row-start-2 justify-self-end whitespace-nowrap text-ui text-text-secondary"
                      title={`Waiting since ${action.at}`}>
                      <span className="sr-only">Waiting </span>{waited(action.at, now)}
                    </span>
                    {incident && <ChevronRight aria-hidden="true" className="col-start-3 row-span-2 row-start-1 size-4 self-center text-text-secondary" />}
                  </>;
                  return (
                    <li key={action.id}>
                      {incident ? (
                        <Pressable onClick={() => onOpen(incident.id)} className={cn(ATTENTION_ROW, 'hover:bg-accent')}>
                          {content}
                        </Pressable>
                      ) : <div className={ATTENTION_ROW}>{content}</div>}
                    </li>
                  );
                })}
                {attentionCount === 0 && (
                  <li className="px-3 py-3 text-ui text-text-secondary" role="status">
                    {attentionReady ? 'Nothing needs attention.' : attentionUnavailable ? 'Attention data is unavailable.' : 'Checking for open work…'}
                  </li>
                )}
              </ul>
              {attentionCount > ATTENTION_PREVIEW && (
                <div className="border-t px-2 py-1">
                  <Button size="sm" variant="ghost" className="w-full justify-between px-1 text-text-secondary"
                    aria-expanded={attentionExpanded} aria-controls="attention-items"
                    onClick={() => setAttentionExpanded(!attentionExpanded)}>
                    {attentionExpanded ? 'Show fewer' : `Show ${attentionCount - ATTENTION_PREVIEW} more`}
                    <ChevronDown aria-hidden="true" className={attentionExpanded ? 'rotate-180' : undefined} />
                  </Button>
                </div>
              )}
            </section>

            <section aria-label="Grid map" className="overflow-hidden rounded-md border bg-card">
              <div className="flex justify-end border-b px-3 py-1">
                <Button size="sm" variant="ghost" onClick={onOpenMap}><MapIcon />Open map</Button>
              </div>
              <div className="h-56 max-h-[--spacing(160)] min-h-44 overflow-hidden compact:resize-y">
                <IncidentMap data={crisisMap} compact countryOverview label="Belgium and neighbouring countries with affected grid assets" />
              </div>
              {mapFigures.length > 0 && <dl className="flex flex-wrap gap-x-6 gap-y-3 border-t px-3 py-2.5">
                {mapFigures.map(({ label, value }) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-ui text-text-secondary">{label}</dt>
                    <dd className="t text-sm font-medium">{value}</dd>
                  </div>
                ))}
              </dl>}
            </section>

            <Collapsible className="group/press tile overflow-hidden rounded-md">
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="w-full justify-start gap-2 px-3 text-ui font-medium">
                  Press updates <span className="t text-text-secondary">{sent} sent</span>
                  <ChevronDown className="ml-auto transition-transform group-data-[state=open]/press:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="border-t">
                <ol className="max-h-[--spacing(90)] divide-y divide-border overflow-y-auto">
                  {external.map((message) => {
                    const { icon: Icon, label } = EXTERNAL[message.kind];
                    return (
                      <li key={message.id} className="grid grid-cols-[--spacing(10)_minmax(0,1fr)] gap-2 px-3 py-2">
                        <time className="t text-ui text-muted-foreground">{message.at}</time>
                        <span className="grid gap-0.5">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui text-muted-foreground">
                            <Icon aria-hidden="true" className="size-3 shrink-0" />
                            <span>{label}</span>
                            <span className="wrap-anywhere">To {message.to}</span>
                            <span className="wrap-anywhere">From {message.by}</span>
                            <span className="uppercase">{message.lang}</span>
                            {message.status === 'draft' && <Badge variant="degraded" shape="square" size="tag">Draft</Badge>}
                          </span>
                          <span className="text-sm wrap-anywhere text-text-secondary">{message.title}</span>
                        </span>
                      </li>
                    );
                  })}
                  {!external.length && <li className="px-3 py-3 text-ui text-muted-foreground">Nothing sent to the press by {clockOf(now)}.</li>}
                </ol>
              </CollapsibleContent>
            </Collapsible>
          </aside>
        } />
      </div>
    </div>
  );
}
