import { GitFork, ListChecks, MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ElapsedCounter } from '@/incident/ElapsedCounter';
import { StateBadge } from '@/incident/IncidentHeader';
import { conflictsAt, figureAt, isOpen, openActions, phaseAt, seconds, stateTone, type Incident } from '@/incident/model';

/** One open incident on the wall, read-only: state, what and where, the latest phase, time since it started and what is still open. */
export function WallIncidentRow({ incident, now }: { incident: Incident; now: number }) {
  const phase = phaseAt(incident.phases, now);
  if (!phase) return null;
  const waiting = openActions(incident.actions, now).filter(isOpen).length;
  const conflicts = conflictsAt(incident.conflicts, now).open.length;
  const figure = incident.figures[0];
  const value = figure && figureAt(figure, now);

  return (
    <article className="relative grid gap-1 py-3 pr-4 pl-5">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: stateTone[phase.state].colour }} />
      <div className="flex items-center gap-3">
        <StateBadge state={phase.state} />
        <h3 className="min-w-0 truncate font-heading text-xl leading-snug">{incident.title}</h3>
        <ElapsedCounter seconds={now - seconds(incident.phases[0].at)} className="ml-auto shrink-0 text-lg text-foreground" />
      </div>
      <p className="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
        <MapPin aria-hidden="true" className="size-4 shrink-0" />{incident.location}
      </p>
      <p className="line-clamp-2 text-base text-text-secondary">
        <span className="t mr-1.5 text-muted-foreground">{phase.at}</span>{phase.text}
      </p>
      <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
        {figure && value && <span>{figure.label} <span className="t ml-1 text-foreground">{value}</span></span>}
        <span className="flex items-center gap-1.5"><ListChecks aria-hidden="true" className="size-4" />
          <span className={cn('t', waiting ? 'text-op-degraded-foreground' : 'text-text-secondary')}>{waiting}</span> actions open
        </span>
        <span className="flex items-center gap-1.5"><GitFork aria-hidden="true" className="size-4" />
          <span className={cn('t', conflicts ? 'text-iq-conflict' : 'text-text-secondary')}>{conflicts}</span> conflicts
        </span>
      </p>
    </article>
  );
}
