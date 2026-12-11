import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ElapsedCounter } from './ElapsedCounter';
import { figureAt, phaseAt, seconds, solved, stateTone, type Incident } from './model';

export function StateBadge({ state, label }: { state: keyof typeof stateTone; label?: string }) {
  return <Badge variant={stateTone[state].badge} shape="square" className="text-ui">{label ?? stateTone[state].label}</Badge>;
}

export function IncidentHeader({ incident, now, onBack }: { incident: Incident; now: number; onBack: () => void }) {
  const phase = phaseAt(incident.phases, now);
  const started = incident.phases[0]?.at;
  const isSolved = solved(incident, now);
  const figures = incident.figures.flatMap((figure) => {
    const value = figureAt(figure, now);
    return value === undefined ? [] : [{ label: figure.label, value, note: figure.note }];
  });

  return (
    <Collapsible asChild className="group/context">
      <header className="grid gap-3 pb-3 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 text-ui"><ArrowLeft />Dashboard</Button>
          <CollapsibleTrigger asChild>
            <Button size="sm" variant="ghost" className="text-ui">
              Context <ChevronDown className="transition-transform group-data-[state=open]/context:rotate-180" />
            </Button>
          </CollapsibleTrigger>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="incident-title" className="text-display font-semibold tracking-tighter">{incident.title}</h1>
          {isSolved ? <StateBadge state="normal" label={`Closed ${incident.solvedAt}`} /> : phase && <StateBadge state={phase.state} />}
        </div>
        {phase ? <p className="flex items-baseline gap-2 text-md">
          <time className="t shrink-0 text-ui text-text-secondary">{phase.at}</time>{phase.text}
        </p> : <p className="text-sm text-text-secondary">{started ? `First update at ${started}` : 'No updates recorded.'}</p>}
        <CollapsibleContent className="grid max-w-4xl gap-2 border-t pt-3 text-sm text-text-secondary">
          {incident.description && <p>{incident.description}</p>}
          <dl className="flex flex-wrap gap-x-5 gap-y-2 text-ui">
            {incident.location && <div><dt>Location</dt><dd className="text-foreground">{incident.location}</dd></div>}
            {started && <div><dt>Started</dt><dd className="t text-foreground">{started}</dd></div>}
            {started && phase && <div>
              <dt>{isSolved ? 'Duration' : 'Elapsed'}</dt>
              <dd className="text-foreground"><ElapsedCounter seconds={(isSolved && incident.solvedAt ? seconds(incident.solvedAt) : now) - seconds(started)} /></dd>
            </div>}
            {incident.tab && <div><dt>Logging tab</dt><dd className="text-foreground">{incident.tab}</dd></div>}
            {figures.map(({ label, value, note }) =>
              <div key={label} title={note}><dt>{label}</dt><dd className="t text-foreground">{value}</dd></div>)}
          </dl>
        </CollapsibleContent>
      </header>
    </Collapsible>
  );
}
