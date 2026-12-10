import type { ReactNode } from 'react';
import { CalendarClock, GitFork, ListChecks, Map as MapIcon, Network, Siren } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { ElapsedCounter } from '@/incident/ElapsedCounter';
import { LevelBadge } from '@/incident/LevelBadge';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import {
  actionStatus, clockOf, conflictsAt, figureAt, isWaiting, known, openActions, phaseAt, seconds, SEVERITY, solved, stateTone, waited, type Crisis,
} from '@/incident/model';
import { SOURCE_ICON } from '@/incident/TimelineLog';
import { IncidentCard } from './IncidentCard';

/**
 * The operational picture of one crisis at the crisis clock: what is happening, how long it has run, and every incident as a tile,
 * the most severe first. A side column holds the crisis map, what needs attention, and the latest logged facts.
 */
export function Dashboard({ crisis, maps, crisisMap, now, clock, onOpen, onOpenMap }: {
  crisis: Crisis;
  maps: Record<string, IncidentMapData>;
  crisisMap: IncidentMapData;
  now: number;
  clock: ReactNode;
  onOpen: (id: string) => void;
  onOpenMap: () => void;
}) {
  const start = seconds(crisis.start);
  const phase = phaseAt(crisis.phases, now);
  const live = crisis.incidents.filter((incident) => phaseAt(incident.phases, now));
  const open = live.filter((incident) => !solved(incident, now))
    .sort((a, b) => SEVERITY[phaseAt(a.phases, now)!.state] - SEVERITY[phaseAt(b.phases, now)!.state] || a.number - b.number);
  const closed = live.filter((incident) => solved(incident, now));
  const upcoming = crisis.incidents.length - live.length;
  const assets = [...crisisMap.lines, ...crisisMap.stations];
  const out = assets.filter(({ state }) => state === 'out').length;
  const isolated = assets.filter(({ state }) => state === 'underControl').length;
  const conflicts = crisis.incidents.flatMap((incident) => conflictsAt(incident.conflicts, now).open.map((conflict) => ({ conflict, incident })));
  const waiting = [...crisis.incidents.flatMap((incident) => openActions(incident.actions, now).filter(isWaiting).map((action) => ({ action, incident })) ),
    ...openActions(crisis.actions, now).filter(isWaiting).map((action) => ({ action, incident: undefined }))]
    .sort((a, b) => seconds(a.action.at) - seconds(b.action.at));
  const latest = crisis.log.filter(({ at }) => known(at, now)).slice(-8).reverse();
  const figure = (label: string) => figureAt(crisis.figures.find((f) => f.label === label)!, now) ?? '—';

  const kpis = [
    { label: 'Open incidents', value: String(open.length), note: `${closed.length} solved · ${upcoming} not started`, tone: open.length ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Assets out', value: String(out + isolated), note: `${out} live · ${isolated} isolated`, tone: out ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Customers without power', value: figure('Customers without power'), note: 'DSO figures', tone: 'text-foreground' },
    { label: 'Offshore lost', value: figure('Offshore lost'), note: `imports ${figure('Imports')}`, tone: 'text-foreground' },
    { label: 'Load shedding', value: figure('Load shedding'), note: 'tranches 7 and 8', tone: 'text-foreground' },
    { label: 'Open conflicts', value: String(conflicts.length), note: 'two sources disagree', tone: conflicts.length ? 'text-iq-conflict' : 'text-foreground' },
    { label: 'Actions waiting', value: String(waiting.length), note: 'blocked or waiting', tone: waiting.length ? 'text-op-degraded-foreground' : 'text-foreground' },
  ];

  return (
    <div className="font-display-scope min-h-full bg-background">
      <header className="border-b bg-strip">
        <div className="grid gap-x-8 gap-y-5 px-4 py-5 narrow:px-6 mid:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <p className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">Dashboard</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <LevelBadge level={crisis.level} size="lg" />
              <span className="t text-text-secondary">{crisis.id}</span>
              {phase && <Badge variant={stateTone[phase.state].badge} shape="square" size="tag">{stateTone[phase.state].label}</Badge>}
              <span className="flex items-center gap-1"><CalendarClock aria-hidden="true" className="size-3.5" />Tue 19 Jan 2027 · exercise</span>
            </div>
            <h1 className="mt-2 font-heading text-display tracking-tighter">{crisis.title}</h1>
            <p className="mt-1 text-ui text-text-secondary">{crisis.location}</p>
            <p className="mt-3 max-w-4xl text-sm text-text-tertiary">{crisis.description}</p>
            {phase && (
              <p className="mt-3 max-w-4xl text-sm text-foreground">
                <span className="t mr-2 text-muted-foreground">{phase.at}</span>{phase.text}
              </p>
            )}
          </div>
          <div className="tile flex flex-col justify-center gap-2 self-end rounded-lg px-5 py-4 mid:min-w-80 mid:items-end mid:text-right">
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-op-out" />Crisis running for</p>
            <ElapsedCounter seconds={now - start} className="text-counter text-foreground" />
            <p className="text-xs text-muted-foreground">Started <span className="t text-text-secondary">{crisis.start} CET</span> · handover <span className="t text-text-secondary">{crisis.end}</span></p>
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-(--z-sticky) border-b bg-background px-4 py-2.5 narrow:px-6">{clock}</div>

      <div className="grid gap-5 px-4 py-5 narrow:px-6">
        <dl className="grid grid-cols-2 gap-2 narrow:grid-cols-4 full:grid-cols-7">
          {kpis.map(({ label, value, note, tone }) => (
            <div key={label} className="tile rounded-lg px-3 py-2.5">
              <dt className="truncate text-2xs text-muted-foreground">{label}</dt>
              <dd className={`t truncate text-title ${tone}`}>{value}</dd>
              <dd className="truncate text-3xs text-muted-foreground">{note}</dd>
            </div>
          ))}
        </dl>

        <div className="grid items-start gap-5 full:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section aria-labelledby="incidents" className="grid gap-3">
            <h2 id="incidents" className="flex items-center gap-2 text-2xs font-bold tracking-wide text-muted-foreground uppercase">
              <Siren aria-hidden="true" className="size-3.5" />Incidents · {open.length} open
            </h2>
            {open.length ? (
              <ul className="grid gap-3 compact:grid-cols-2">
                {open.map((incident) => (
                  <li key={incident.id}><IncidentCard incident={incident} map={maps[incident.id]} now={now} start={start} onOpen={() => onOpen(incident.id)} /></li>
                ))}
              </ul>
            ) : <p className="tile rounded-lg p-4 text-muted-foreground">No incident open at {clockOf(now)}.</p>}
            {closed.length > 0 && (
              <>
                <h2 className="mt-2 text-2xs font-bold tracking-wide text-muted-foreground uppercase">Solved · {closed.length}</h2>
                <ul className="grid gap-3 compact:grid-cols-2">
                  {closed.map((incident) => (
                    <li key={incident.id}><IncidentCard incident={incident} map={maps[incident.id]} now={now} start={start} onOpen={() => onOpen(incident.id)} /></li>
                  ))}
                </ul>
              </>
            )}
            {upcoming > 0 && <p className="text-xs text-muted-foreground">{upcoming} more incidents are logged later in the day. Run the clock to see them start.</p>}
          </section>

          <aside className="grid gap-3">
            <section aria-labelledby="crisis-map" className="tile flex h-[--spacing(96)] flex-col overflow-hidden rounded-lg">
              <header className="flex items-center gap-2 border-b bg-strip py-2 pr-2 pl-3">
                <Network aria-hidden="true" className="size-4 text-primary" />
                <h2 id="crisis-map" className="font-heading text-base">Grid situation</h2>
                <span className="ml-auto text-2xs text-muted-foreground">{assets.filter(({ state }) => state !== 'endpoint').length} assets involved</span>
                <Button size="icon-sm" variant="ghost" aria-label="Open the live map" onClick={onOpenMap}><MapIcon /></Button>
              </header>
              <div className="min-h-0 flex-1"><IncidentMap data={crisisMap} compact label="Map of every asset involved in the crisis" /></div>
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
                    <Pressable onClick={() => onOpen(incident.id)} className="grid w-full gap-0.5 px-3 py-2 text-left hover:bg-accent">
                      <span className="flex items-center gap-2 text-2xs text-iq-conflict"><GitFork aria-hidden="true" className="size-3" />Conflict · incident {incident.number}</span>
                      <span className="text-ui text-foreground">{conflict.subject}: {conflict.property.toLowerCase()}</span>
                      <span className="t text-2xs text-text-tertiary">{conflict.reports[0].value} vs {conflict.reports[1].value}</span>
                    </Pressable>
                  </li>
                ))}
                {waiting.map(({ action, incident }) => (
                  <li key={action.id}>
                    <Pressable onClick={() => incident && onOpen(incident.id)} disabled={!incident} className="grid w-full gap-0.5 px-3 py-2 text-left hover:bg-accent disabled:opacity-100">
                      <span className="flex items-center gap-2 text-2xs">
                        <Badge variant={actionStatus[action.status].badge} shape="square" size="tag">{actionStatus[action.status].label}</Badge>
                        <span className="text-muted-foreground">{incident ? `incident ${incident.number}` : 'crisis-wide'} · {action.owner} · {waited(action.at, now)}</span>
                      </span>
                      <span className="text-ui text-foreground">{action.title}</span>
                    </Pressable>
                  </li>
                ))}
                {!conflicts.length && !waiting.length && <li className="px-3 py-3 text-ui text-muted-foreground">Nothing waits at {clockOf(now)}.</li>}
              </ul>
            </section>

            <section aria-labelledby="latest" className="tile overflow-hidden rounded-lg">
              <header className="flex items-center gap-2 border-b bg-strip px-3 py-2">
                <h2 id="latest" className="font-heading text-base">Latest in the logging</h2>
              </header>
              <ol className="divide-y divide-border">
                {latest.map((entry) => {
                  const Icon = SOURCE_ICON[entry.kind];
                  return (
                    <li key={entry.id} className="grid grid-cols-[--spacing(10)_minmax(0,1fr)] gap-2 px-3 py-2">
                      <time className="t text-2xs text-muted-foreground">{entry.at}</time>
                      <span className="grid gap-0.5">
                        <span className="line-clamp-2 text-ui text-text-secondary">{entry.title}</span>
                        <span className="flex items-center gap-1 truncate text-3xs text-muted-foreground"><Icon aria-hidden="true" className="size-3" />{entry.source}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
