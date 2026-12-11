import { MapPin } from 'lucide-react';
import { groupByTeam, type Person } from './model';

/** Crisis rooms first, then the regional cells and the field, then partners. */
export const TEAM_ORDER = ['Main crisis room', 'CCP', 'CCI', 'CCC', 'CCNO', 'CC-Sud', 'NCC', 'SOC', 'Cyber cell', 'IT', 'Field North', 'Field South'];

const TEAM_NAMES: Record<string, string> = {
  CCP: 'Transmission', CCI: 'Infrastructure', CCC: 'Communication', CCNO: 'Regional cell North', 'CC-Sud': 'Regional cell South',
  NCC: 'National dispatching', SOC: 'Security operations', 'NCCN liaison': 'Federal crisis centre', DSO: 'Distribution operators',
};

/** People involved, grouped by team. */
export function PeopleList({ people, teamNames = TEAM_NAMES }: { people: readonly Person[]; teamNames?: Record<string, string> }) {
  if (!people.length) return <p className="text-sm text-text-secondary">No people recorded at this replay time.</p>;
  return (
    <div className="divide-y">
      {groupByTeam(people, TEAM_ORDER).map(([team, members]) => (
        <section key={team} aria-label={team}
          className="grid items-start gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0 narrow:grid-cols-[--spacing(28)_minmax(0,1fr)]">
          <h3 className="grid gap-0.5 text-ui wrap-anywhere text-text-secondary">
            <span className="font-medium">{team}</span>
            {teamNames[team] && <span className="wrap-anywhere text-muted-foreground">{teamNames[team]}</span>}
          </h3>
          <ul className="grid gap-0.5">
            {members.map((person) => {
              const details = [person.role, person.organisation !== 'Elia' ? person.organisation : '', person.assignment]
                .filter(Boolean).join(' · ');
              return (
                <li key={person.id} className="flex items-start gap-2.5 py-1 first:pt-0 last:pb-0">
                  <span className="grid min-w-0 flex-1">
                    <span className="text-sm font-medium wrap-anywhere text-foreground">{person.name}</span>
                    {details && <span className="text-ui wrap-anywhere text-text-secondary">{details}</span>}
                  </span>
                  {person.onSite && (
                    <span className="flex shrink-0 items-center gap-1 text-ui text-op-normal-foreground">
                      <MapPin aria-hidden="true" className="size-3" />On site
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
