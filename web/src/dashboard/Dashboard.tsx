import type { ReactNode } from 'react';
import { CheckCheck, GitFork, ListChecks, Mail, Map as MapIcon, Megaphone, Network, Newspaper, Phone, Siren, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import {
  actionStatus, clockOf, conflictsAt, figureAt, isOpen, known, openActions, phaseAt, seconds, SEVERITY, solved, waited, type Crisis, type ExternalMessage,
} from '@/incident/model';
import { useReviews } from '@/incident/review-context';
import { SOURCE_ICON } from '@/incident/TimelineLog';
import { IncidentCard } from './IncidentCard';
import { useLastSeen } from './use-last-seen';

/** At least this many facts show, the new ones always. */
const FACTS = 8;
const EXTERNAL: Record<ExternalMessage['kind'], { icon: LucideIcon; label: string }> = {
  release: { icon: Newspaper, label: 'Press release' },
  statement: { icon: Mail, label: 'Statement' },
  answer: { icon: Phone, label: 'Answer' },
};

/**
 * The operational picture of one crisis at the crisis clock: key figures and every incident as a tile,
 * the most severe first. A side column holds the crisis map, what needs attention, the latest facts (new ones since the viewer
 * last looked are marked) and what was sent to the press.
 */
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
  const live = crisis.incidents.filter((incident) => phaseAt(incident.phases, now));
  const open = live.filter((incident) => !solved(incident, now))
    .sort((a, b) => SEVERITY[phaseAt(a.phases, now)!.state] - SEVERITY[phaseAt(b.phases, now)!.state] || a.number - b.number);
  const closed = live.filter((incident) => solved(incident, now));
  const assets = [...crisisMap.lines, ...crisisMap.stations];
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
  const { seen, markSeen } = useLastSeen(`axiom.dashboard.seen.${crisis.id}`, now);
  const isNew = (at: string) => seconds(at) > seen;
  const facts = crisis.log.filter(({ at }) => known(at, now));
  const fresh = facts.filter(({ at }) => isNew(at)).length;
  const latest = facts.slice(-Math.max(FACTS, fresh)).reverse();
  const external = crisis.external.filter(({ at }) => known(at, now)).reverse();
  const sent = external.filter(({ status }) => status === 'sent').length;
  const figure = (label: string) => figureAt(crisis.figures.find((f) => f.label === label)!, now) ?? '—';

  const kpis = [
    { label: 'Open incidents', value: incidentStatus === 'ready' ? String(open.length) : '—',
      note: incidentStatus === 'ready' ? `${closed.length} solved` : 'Awaiting incident reports', tone: open.length ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Assets out', value: reportMinute === undefined ? '—' : String(out), note: assetNote, tone: out ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Customers without power', value: figure('Customers without power'),
      note: crisis.figures.find(({ label }) => label === 'Customers without power')?.note ?? 'Crisis-wide total', tone: 'text-foreground' },
    { label: 'Offshore lost', value: figure('Offshore lost'), note: `imports ${figure('Imports')}`, tone: 'text-foreground' },
    { label: 'Load shedding', value: figure('Load shedding'), note: 'Reported status', tone: 'text-foreground' },
    { label: 'Open conflicts', value: reportStatus === 'ready' ? String(conflicts.length) : '—', note: 'two sources disagree', tone: conflicts.length ? 'text-iq-conflict' : 'text-foreground' },
    { label: 'Actions still open', value: incidentStatus === 'ready' ? String(waiting.length) : '—',
      note: 'No progress logged', tone: waiting.length ? 'text-op-degraded-foreground' : 'text-foreground' },
  ];

  return (
    <div className="font-display-scope min-h-full bg-background">

      <div className="sticky top-0 z-(--z-sticky) border-b bg-background px-4 py-2.5 narrow:px-6">{clock}</div>

      <div className="grid gap-5 px-4 py-5 narrow:px-6">
        <dl className="grid grid-cols-2 gap-2 narrow:grid-cols-4 full:grid-cols-7">
          {kpis.map(({ label, value, note, tone }) => (
            <div key={label} className="tile rounded-lg px-3 py-2.5">
              <dt className="truncate text-2xs text-muted-foreground">{label}</dt>
              <dd className={`t truncate text-title ${tone}`}>{value}</dd>
              <dd className="truncate text-3xs text-muted-foreground" title={note}>{note}</dd>
            </div>
          ))}
        </dl>

        <div className="grid items-start gap-5 full:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="incidents" className="grid gap-3">
            <h2 id="incidents" className="flex items-center gap-2 text-2xs font-bold tracking-wide text-muted-foreground uppercase">
              <Siren aria-hidden="true" className="size-3.5" />Incidents · {open.length} open
            </h2>
            {open.length ? (
              <ul className="grid gap-3 compact:grid-cols-2">
                {open.map((incident) => (
                  <li key={incident.id}><IncidentCard incident={incident} now={now} onOpen={() => onOpen(incident.id)} /></li>
                ))}
              </ul>
            ) : <p className="tile rounded-lg p-4 text-muted-foreground" role="status">
              {incidentStatus === 'loading' ? 'Loading incidents…' : incidentStatus === 'unavailable'
                ? 'Incident reports are unavailable.' : `No incident open at ${clockOf(now)}.`}
            </p>}
            {closed.length > 0 && (
              <>
                <h2 className="mt-2 text-2xs font-bold tracking-wide text-muted-foreground uppercase">Solved · {closed.length}</h2>
                <ul className="grid gap-3 compact:grid-cols-2">
                  {closed.map((incident) => (
                    <li key={incident.id}><IncidentCard incident={incident} now={now} onOpen={() => onOpen(incident.id)} /></li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <aside className="grid gap-3">
            <section aria-labelledby="crisis-map" className="tile flex h-[--spacing(150)] flex-col overflow-hidden rounded-lg">
              <header className="flex items-center gap-2 border-b bg-strip py-2 pr-2 pl-3">
                <Network aria-hidden="true" className="size-4 text-primary" />
                <h2 id="crisis-map" className="font-heading text-base">Grid situation</h2>
                <span className="ml-auto text-2xs text-muted-foreground">{assets.filter(({ state }) => state !== 'endpoint').length} assets involved</span>
                <Button size="icon-sm" variant="ghost" aria-label="Open the live map" onClick={onOpenMap}><MapIcon /></Button>
              </header>
              <div className="min-h-0 flex-1"><IncidentMap data={crisisMap} compact countryOverview label="Belgium and neighbouring countries with affected grid assets" /></div>
            </section>

            <section aria-labelledby="attention" className="tile overflow-hidden rounded-lg">
              <header className="flex items-center gap-2 border-b bg-strip px-3 py-2">
                <ListChecks aria-hidden="true" className="size-4 text-primary" />
                <h2 id="attention" className="font-heading text-base">Needs attention</h2>
                <Badge variant="count" size="sm">{conflicts.length + waiting.length}</Badge>
              </header>
              <ul className="max-h-[--spacing(90)] divide-y divide-border overflow-y-auto">
                {conflicts.map(({ conflict, incident }) => (
                  <li key={conflict.id}>
                    <Pressable onClick={() => openConflict(conflict.id)} className="grid w-full gap-0.5 px-3 py-2 text-left hover:bg-accent">
                      <span className="flex items-center gap-2 text-2xs text-iq-conflict">
                        <GitFork aria-hidden="true" className="size-3 shrink-0" /><span className="truncate">Conflict · {incident?.title ?? 'crisis-wide'}</span>
                      </span>
                      <span className="text-ui text-foreground">{conflict.subject}: {conflict.property.toLowerCase()}</span>
                      <span className="t text-2xs text-text-tertiary">{conflict.reports[0].value} vs {conflict.reports[1].value}</span>
                      <span className="flex flex-wrap gap-x-2 text-3xs text-muted-foreground">
                        <span className="text-iq-conflict">Open</span>
                      </span>
                    </Pressable>
                  </li>
                ))}
                {waiting.map(({ action, incident }) => (
                  <li key={action.id}>
                    <Pressable onClick={() => incident && onOpen(incident.id)} disabled={!incident} className="grid w-full gap-0.5 px-3 py-2 text-left hover:bg-accent disabled:opacity-100">
                      <span className="flex items-center gap-2 text-2xs">
                        <Badge variant={actionStatus[action.status].badge} shape="square" size="tag">{actionStatus[action.status].label}</Badge>
                        <span className="text-muted-foreground">{incident?.title ??
                          (action.scope === 'unassigned' ? 'Unassigned' : 'Crisis-wide')} · {action.owner} · {waited(action.at, now)}</span>
                      </span>
                      <span className="text-ui text-foreground">{action.title}</span>
                    </Pressable>
                  </li>
                ))}
                {!conflicts.length && !waiting.length && <li className="px-3 py-3 text-ui text-muted-foreground">Nothing needs attention at {clockOf(now)}.</li>}
              </ul>
            </section>

            <section aria-labelledby="latest" className="tile overflow-hidden rounded-lg">
              <header className="flex min-h-11 items-center gap-2 border-b bg-strip py-1.5 pr-1.5 pl-3">
                <h2 id="latest" className="font-heading text-base">Latest facts</h2>
                {fresh > 0 && <Badge variant="notification" size="sm">{fresh} new</Badge>}
                {fresh > 0 && <Button size="sm" variant="ghost" className="ml-auto" onClick={markSeen}><CheckCheck />Mark seen</Button>}
              </header>
              <ol className="max-h-[--spacing(120)] overflow-y-auto">
                {!latest.length && <li className="px-3 py-3 text-ui text-muted-foreground">
                  {reportStatus === 'loading' ? 'Loading reports…' : reportStatus === 'unavailable' ? 'Reports are unavailable.' : 'No reports at this replay time.'}
                </li>}
                {latest.map((entry) => {
                  const Icon = SOURCE_ICON[entry.kind];
                  const isFresh = isNew(entry.at);
                  return (
                    <li key={entry.id} className={cn('relative grid grid-cols-[--spacing(10)_minmax(0,1fr)] gap-2 border-b px-3 py-2 last:border-b-0', isFresh && 'bg-primary/10')}>
                      {isFresh && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
                      <time className={cn('t text-2xs', isFresh ? 'text-primary' : 'text-muted-foreground')}>{entry.at}</time>
                      <span className="grid gap-0.5">
                        <span className={cn('line-clamp-2 text-ui', isFresh ? 'text-foreground' : 'text-text-secondary')}>{entry.title}</span>
                        <span className="flex items-center gap-1 truncate text-3xs text-muted-foreground">
                          <Icon aria-hidden="true" className="size-3" />{entry.source}
                          {isFresh && <span className="sr-only"> · new since you last looked</span>}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {fresh > 0 && <p className="border-t bg-strip px-3 py-1.5 text-3xs text-muted-foreground">Highlighted: new since you last looked, at {clockOf(seen)}.</p>}
            </section>

            <section aria-labelledby="external" className="tile overflow-hidden rounded-lg">
              <header className="flex items-center gap-2 border-b bg-strip px-3 py-2">
                <Megaphone aria-hidden="true" className="size-4 text-primary" />
                <h2 id="external" className="font-heading text-base">External communication</h2>
                <Badge variant="count" size="sm">{sent}</Badge>
                <span className="ml-auto text-2xs text-muted-foreground">sent to the press</span>
              </header>
              <ol className="max-h-[--spacing(90)] divide-y divide-border overflow-y-auto">
                {external.map((message) => {
                  const { icon: Icon, label } = EXTERNAL[message.kind];
                  return (
                    <li key={message.id} className="grid grid-cols-[--spacing(10)_minmax(0,1fr)] gap-2 px-3 py-2">
                      <time className="t text-2xs text-muted-foreground">{message.at}</time>
                      <span className="grid gap-0.5">
                        <span className="flex items-center gap-1.5 text-3xs text-muted-foreground">
                          <Icon aria-hidden="true" className="size-3 shrink-0" />
                          <span className="truncate">{label} · {message.to} · {message.by}</span>
                          <span className="uppercase">{message.lang}</span>
                          {message.status === 'draft' && <Badge variant="degraded" shape="square" size="tag">Draft · not sent</Badge>}
                        </span>
                        <span className={cn('line-clamp-2 text-ui', message.status === 'draft' ? 'text-text-tertiary' : 'text-text-secondary')}>{message.title}</span>
                      </span>
                    </li>
                  );
                })}
                {!external.length && <li className="px-3 py-3 text-ui text-muted-foreground">Nothing sent to the press by {clockOf(now)}.</li>}
              </ol>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
