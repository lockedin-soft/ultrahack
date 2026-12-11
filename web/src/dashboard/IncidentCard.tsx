import { ArrowRight, Clock3 } from 'lucide-react';
import { Pressable } from '@/components/ui/pressable';
import { StateBadge } from '@/incident/IncidentHeader';
import { phaseAt, solved, type Incident } from '@/incident/model';

export function IncidentCard({ incident, now, onOpen }: {
  incident: Incident;
  now: number;
  onOpen: () => void;
}) {
  const phase = phaseAt(incident.phases, now);
  if (!phase) return null;
  const started = incident.phases[0].at;
  const closed = solved(incident, now);

  return (
    <Pressable onClick={onOpen}
      className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 py-3 text-left hover:bg-accent">
      <span className="grid min-w-0 gap-0.5">
        <span className="text-sm font-medium wrap-anywhere">{incident.title}</span>
        <span className="flex items-baseline gap-3 text-ui text-text-secondary">
          <span className="inline-flex shrink-0 items-baseline gap-1.5" title="Recorded start time">
            <Clock3 aria-hidden="true" className="size-3 self-center" />
            <span className="sr-only">Started </span>
            <time dateTime={started} className="t font-medium text-foreground">{started}</time>
          </span>
          {incident.location && <span className="min-w-0 wrap-anywhere">{incident.location}</span>}
        </span>
      </span>
      <StateBadge state={closed ? 'normal' : phase.state} label={closed ? 'Closed' : undefined} />
      <ArrowRight aria-hidden="true" className="size-4 text-text-secondary" />
    </Pressable>
  );
}
