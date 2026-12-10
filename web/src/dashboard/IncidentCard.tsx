import { ArrowRight, CircleCheck, Clock3, GitFork, ListChecks, MapPin, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { ElapsedCounter } from '@/incident/ElapsedCounter';
import { StateBadge } from '@/incident/IncidentHeader';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import { activity, conflictsAt, figureAt, isWaiting, known, openActions, phaseAt, seconds, solved, stateTone, type Incident } from '@/incident/model';

const BARS = 24;

/** One incident of the crisis, as known at `now`. The title is the click target; it stretches over the whole card. */
export function IncidentCard({ incident, map, now, start, onOpen }: {
  incident: Incident;
  map: IncidentMapData;
  now: number;
  /** Start of the crisis, for the activity bars. */
  start: number;
  onOpen: () => void;
}) {
  const phase = phaseAt(incident.phases, now);
  if (!phase) return null;
  const isSolved = solved(incident, now);
  const begin = seconds(incident.phases[0].at);
  const actions = openActions(incident.actions, now);
  const waiting = actions.filter(isWaiting).length;
  const conflicts = conflictsAt(incident.conflicts, now).open.length;
  const people = incident.people.filter(({ firstAt }) => known(firstAt, now)).length;
  const facts = incident.log.filter(({ at }) => known(at, now));
  const bars = activity(facts, start, Math.max(now, start + 3600), BARS);
  const tallest = Math.max(1, ...bars);
  const figure = incident.figures[0];
  const value = figure && figureAt(figure, now);
  const tone = stateTone[phase.state];

  return (
    <article className={cn('group/card tile relative flex h-full flex-col overflow-hidden rounded-lg transition-colors hover:border-line-strong focus-within:border-primary', isSolved && 'opacity-80')}>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: tone.colour }} />
      <div className="flex items-center gap-2 border-b bg-strip py-2 pr-3 pl-4">
        <span className="t flex size-6 items-center justify-center rounded-sm border border-line-strong text-xs">{incident.number}</span>
        {isSolved ? <Badge variant="normal" shape="square" size="tag"><CircleCheck />Solved</Badge> : <StateBadge state={phase.state} />}
        <span className="text-2xs text-muted-foreground">{incident.region}</span>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-text-secondary">
          <Clock3 aria-hidden="true" className="size-3.5 text-muted-foreground" />
          <ElapsedCounter seconds={(isSolved && incident.solvedAt ? seconds(incident.solvedAt) : now) - begin} className="text-foreground" />
        </span>
      </div>

      <div className="grid flex-1 grid-cols-[minmax(0,1fr)_--spacing(34)] gap-3 px-4 pt-3 pb-3">
        <div className="grid min-w-0 content-start gap-1.5">
          <h3 className="font-heading text-lg leading-snug tracking-tight">
            <Pressable onClick={onOpen} className="text-left text-foreground after:absolute after:inset-0 after:content-[''] hover:text-primary">
              {incident.title}
            </Pressable>
          </h3>
          <p className="flex items-center gap-1 truncate text-2xs text-muted-foreground">
            <MapPin aria-hidden="true" className="size-3 shrink-0" />{incident.location}
          </p>
          <p className="mt-1 line-clamp-3 text-ui text-text-secondary">
            <span className="t mr-1 text-muted-foreground">{phase.at}</span>{phase.text}
          </p>
        </div>
        <div className="h-32 overflow-hidden rounded-md border bg-background">
          {incident.mapAssets.length ? (
            <IncidentMap data={map} compact legend={false} label={`Map preview of ${incident.title}`} />
          ) : (
            <div className="flex h-full flex-col justify-center gap-1 px-2.5">
              <span className="text-3xs text-muted-foreground">{figure?.label}</span>
              <span className="t text-base text-foreground">{value ?? '—'}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-auto grid gap-2 border-t px-4 py-2.5">
        <div aria-hidden="true" className="flex h-5 items-end gap-px">
          {bars.map((count, index) => (
            <span key={index} className="flex-1 rounded-t-xs bg-primary/55" style={{ height: `${count ? Math.max(15, 100 * count / tallest) : 6}%` }} />
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          <span className="flex items-center gap-1"><ListChecks aria-hidden="true" className="size-3" />
            <span className={cn('t', waiting ? 'text-op-degraded-foreground' : 'text-text-secondary')}>{waiting}</span> waiting of {actions.length}
          </span>
          <span className="flex items-center gap-1"><GitFork aria-hidden="true" className="size-3" />
            <span className={cn('t', conflicts ? 'text-iq-conflict' : 'text-text-secondary')}>{conflicts}</span> conflicts
          </span>
          <span className="flex items-center gap-1"><Users aria-hidden="true" className="size-3" /><span className="t text-text-secondary">{people}</span> people</span>
          <span className="ml-auto flex items-center gap-1 text-primary" aria-hidden="true">
            {facts.length} facts<ArrowRight className="size-3 transition-transform group-hover/card:translate-x-0.5" />
          </span>
        </p>
      </div>
    </article>
  );
}
