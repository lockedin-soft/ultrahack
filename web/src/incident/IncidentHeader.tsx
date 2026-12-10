import { ArrowLeft, CircleCheck, MapPin } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ElapsedCounter } from './ElapsedCounter';
import { clockOf, figureAt, phaseAt, seconds, solved, stateTone, type Incident } from './model';

export function StateBadge({ state, label }: { state: keyof typeof stateTone; label?: string }) {
  return <Badge variant={stateTone[state].badge} shape="square" size="tag">{label ?? stateTone[state].label}</Badge>;
}

/** The incident's top bar: what, where, the situation at the crisis clock, and a large counter since the incident started. */
export function IncidentHeader({ incident, crisisTitle, now, onBack }: {
  incident: Incident;
  crisisTitle: string;
  now: number;
  onBack: () => void;
}) {
  const phase = phaseAt(incident.phases, now);
  const begin = seconds(incident.phases[0].at);
  const isSolved = solved(incident, now);
  const figures = incident.figures.map((figure) => ({ label: figure.label, value: figureAt(figure, now) })).filter(({ value }) => value);

  return (
    <header className="border-b bg-strip">
      <div className="grid gap-x-8 gap-y-5 px-4 pt-3 pb-5 narrow:px-6 mid:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
            <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}><ArrowLeft />{crisisTitle}</Button>
            <span aria-hidden="true">/</span>
            <span>Incident {incident.number}</span>
          </nav>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="t flex size-7 items-center justify-center rounded-sm border border-line-strong text-ui text-foreground">{incident.number}</span>
            {phase && <StateBadge state={phase.state} />}
            {isSolved && <Badge variant="normal" shape="square" size="tag"><CircleCheck />Solved {incident.solvedAt}</Badge>}
            <Badge variant="outline" shape="square" size="tag">{incident.region}</Badge>
            <span>Logging tab “{incident.tab}”</span>
          </div>
          <h1 className="mt-3 font-heading text-display tracking-tighter text-foreground">{incident.title}</h1>
          <p className="mt-1.5 flex items-center gap-1.5 text-ui text-text-secondary">
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-primary" />{incident.location}
          </p>
          <p className="mt-3 max-w-3xl text-sm text-text-tertiary">{incident.description}</p>
          <section aria-label="Situation" className="tile mt-4 max-w-5xl rounded-lg px-4 py-3"
            style={phase ? { borderLeftColor: stateTone[phase.state].colour, borderLeftWidth: 'var(--border-width-emphasis)' } : undefined}>
            <h2 className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">Situation at {clockOf(now)}</h2>
            <p className="mt-1 text-sm text-foreground">{phase ? phase.text : `Nothing logged yet. The first fact comes at ${incident.phases[0].at}.`}</p>
            {figures.length > 0 && (
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                {figures.map(({ label, value }) => (
                  <div key={label}>
                    <dt className="text-2xs text-muted-foreground">{label}</dt>
                    <dd className="t text-base text-foreground">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </div>

        <div className="tile flex flex-col justify-center gap-2 self-end rounded-lg px-5 py-4 mid:min-w-80 mid:items-end mid:text-right">
          <p className="flex items-center gap-2 text-xs text-muted-foreground mid:justify-end">
            <span aria-hidden="true" className={cn('size-2 rounded-full', isSolved ? 'bg-op-normal' : 'animate-pulse bg-op-out')} />
            {isSolved ? 'Duration' : 'Time since start'}
          </p>
          <ElapsedCounter seconds={!phase ? 0 : (isSolved && incident.solvedAt ? seconds(incident.solvedAt) : now) - begin} className="text-counter text-foreground" />
          <dl className="grid w-fit grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-xs mid:self-end">
            <dt className="text-muted-foreground">Started</dt>
            <dd className="t text-text-secondary">{incident.phases[0].at} CET</dd>
            <dt className="text-muted-foreground">Last update</dt>
            <dd className="t text-text-secondary">{phase?.at ?? '—'}</dd>
          </dl>
        </div>
      </div>
    </header>
  );
}
