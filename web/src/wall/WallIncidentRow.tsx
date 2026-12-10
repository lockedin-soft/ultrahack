import { GitFork, ListChecks } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { StateBadge } from '@/incident/IncidentHeader';
import { conflictsAt, figureAt, isOpen, openActions, phaseAt, seconds, stateTone, waited, type Incident } from '@/incident/model';

/**
 * One open incident on the wall, read-only, in two lines so every open incident fits:
 * state, title, key figure and how long it has run; then the latest logged phase and only the counts that need someone.
 * A phase logged within `recent` seconds is marked as an update.
 */
export function WallIncidentRow({ incident, now, recent }: { incident: Incident; now: number; recent: number }) {
  const phase = phaseAt(incident.phases, now);
  if (!phase) return null;
  const waiting = openActions(incident.actions, now).filter(isOpen).length;
  const conflicts = conflictsAt(incident.conflicts, now).open.length;
  const figure = incident.figures[0];
  const value = figure && figureAt(figure, now);
  const updated = now - seconds(phase.at) <= recent;

  return (
    <article className={cn('@container relative grid gap-1 py-2.5 pr-4 pl-5', updated && 'bg-primary/10')}>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: stateTone[phase.state].colour }} />
      <div className="flex min-w-0 items-center gap-3">
        <StateBadge state={phase.state} />
        <h3 className="min-w-0 truncate font-heading text-lg leading-snug">{incident.title}</h3>
        {figure && value && (
          <span className="ml-auto min-w-0 max-w-1/2 shrink-2 truncate text-sm text-muted-foreground" title={`${figure.label} ${value}`}>
            <span className="hidden @2xl:inline">{figure.label} </span><span className="t ml-1 text-base text-foreground">{value}</span>
          </span>
        )}
        <span className={cn('t shrink-0 text-sm text-text-tertiary', !(figure && value) && 'ml-auto')}>
          <span className="sr-only">Running for </span>{waited(incident.phases[0].at, now)}
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-base text-text-secondary">
          <span className={cn('t mr-1.5', updated ? 'text-primary' : 'text-muted-foreground')}>{phase.at}</span>{phase.text}
        </p>
        {updated && <Badge variant="notification" size="sm" className="shrink-0">Updated</Badge>}
        {waiting > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-sm text-op-degraded-foreground">
            <ListChecks aria-hidden="true" className="size-4" /><span className="t">{waiting}</span> {waiting === 1 ? 'action' : 'actions'}
          </span>
        )}
        {conflicts > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-sm text-iq-conflict">
            <GitFork aria-hidden="true" className="size-4" /><span className="t">{conflicts}</span> {conflicts === 1 ? 'conflict' : 'conflicts'}
          </span>
        )}
      </div>
    </article>
  );
}
