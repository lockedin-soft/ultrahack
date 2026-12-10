import { MapPin } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { groupByTeam, type Person } from './model';

/** Crisis rooms first, then the regional cells and the field, then partners. */
export const TEAM_ORDER = ['Main crisis room', 'CCP', 'CCI', 'CCC', 'CCNO', 'CC-Sud', 'NCC', 'SOC', 'Cyber cell', 'IT', 'Field North', 'Field South'];

const TEAM_NAMES: Record<string, string> = {
  CCP: 'Transmission', CCI: 'Infrastructure', CCC: 'Communication', CCNO: 'Regional cell North', 'CC-Sud': 'Regional cell South',
  NCC: 'National dispatching', SOC: 'Security operations', 'NCCN liaison': 'Federal crisis centre', DSO: 'Distribution operators',
};

const initials =(name: string) => name.replace(/^(Lt\.|Cpt\.|Kapt\.|Insp\.)\s+/, '').split(/\s+/).slice(0, 2).map((part) => part[0]).join('');

/** People involved, grouped by team. */
export function PeopleList({ people, teamNames = TEAM_NAMES }: { people: readonly Person[]; teamNames?: Record<string, string> }) {
  if (!people.length) return <p className="p-1 text-muted-foreground">No people listed.</p>;
  return (
    <div className="grid gap-4">
      {groupByTeam(people, TEAM_ORDER).map(([team, members]) => (
        <section key={team} aria-label={team}>
          <h3 className="mb-1.5 flex items-center gap-2 text-2xs text-muted-foreground">
            <span className="font-bold tracking-wide text-text-secondary uppercase">{team}</span>
            {teamNames[team] && <span className="truncate">{teamNames[team]}</span>}
            <Badge variant="count" size="sm" className="ml-auto">{members.length}</Badge>
          </h3>
          <ul className="grid gap-1">
            {members.map((person) => (
              <li key={person.id} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-accent">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-2xs font-semibold text-text-secondary">
                  {initials(person.name)}
                </span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-ui font-medium text-foreground">{person.name}</span>
                  <span className="truncate text-2xs text-muted-foreground" title={person.assignment}>
                    {[person.role, person.organisation !== 'Elia' ? person.organisation : '', person.assignment]
                      .filter(Boolean).join(' · ')}
                  </span>
                </span>
                {person.onSite && (
                  <span className="flex shrink-0 items-center gap-1 text-2xs text-op-normal-foreground">
                    <MapPin aria-hidden="true" className="size-3" />On site
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
