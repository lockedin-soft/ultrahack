import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import scenarioClaims from '../../../data/ontology/scenario-claims.json';
import { minutes } from './grid-adapter';
import type { Scenario } from './incident-timeline';

// Display names from the original email From header and Teams message authors.
const reporterNames: Record<string, string> = {
  'koenraad.verbist@elia.example': 'Koenraad Verbist',
  'michiel.de.smet@elia.example': 'Michiel De Smet',
  'kristof.aerts@elia.example': 'Kristof Aerts',
};

const propertyLabels: Record<string, string> = {
  incident_event: 'Incident',
  operating_status: 'Operating status',
};

const brusselsDateTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Brussels',
});

const claims = scenarioClaims.map((claim, index) => {
  const recordedAt = brusselsDateTime.format(new Date(claim.recorded_at));
  const availableAt = brusselsDateTime.format(new Date(Math.max(Date.parse(claim.recorded_at), Date.parse(claim.observed_at))));
  const [date, time] = availableAt.split(' ');
  return { ...claim, index, availableDate: date, availableMinute: minutes(time), recordedTime: recordedAt.split(' ')[1] };
});

export function AssetFacts({ scenario, subjectRef, minute }: {
  scenario: Pick<Scenario, 'id' | 'date'>;
  subjectRef: string;
  minute: number;
}) {
  const facts = claims.filter((claim) =>
    claim.subject_ref === subjectRef &&
    claim.scenario_id === `SYN-2027-${scenario.id}` &&
    (claim.availableDate < scenario.date ||
      (claim.availableDate === scenario.date && claim.availableMinute <= minute)),
  );

  const reports = new Map<string, typeof facts>();
  for (const fact of facts) {
    const key = JSON.stringify([fact.source_id, fact.recorded_at, fact.provenance.file, fact.provenance.message_id]);
    const report = reports.get(key);
    if (report) report.push(fact);
    else reports.set(key, [fact]);
  }

  return (
    <Collapsible className="group/reports border-t border-line-strong pt-2">
      <CollapsibleTrigger asChild>
        <Button size="sm" className="w-full justify-between">
          Reported facts
          <ChevronDown aria-hidden="true" className="transition-transform group-data-[state=open]/reports:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 text-xs">
        {facts.length ? (
          <ul className="grid gap-2">
            {Array.from(reports, ([key, [report, ...otherFacts]]) => (
              <li key={key} className="grid gap-1.5 rounded-md border bg-card p-2.5">
                <dl className="grid gap-1">
                  {[report, ...otherFacts].map((fact) => (
                    <div key={fact.index}>
                      <dt className="inline font-medium text-foreground">
                        {propertyLabels[fact.property] ?? fact.property.replaceAll('_', ' ')}
                      </dt>
                      <dd className="inline text-foreground">{' · '}{fact.value.replaceAll('_', ' ')}</dd>
                      {fact.provenance.impact && <dd>{fact.provenance.impact}</dd>}
                    </div>
                  ))}
                </dl>
                <p className="wrap-anywhere text-muted-foreground">
                  Reported by {reporterNames[report.source_id] ?? report.source_id}
                  {' · Logged '}<time dateTime={report.recorded_at}>{report.recordedTime}</time>
                </p>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground">No reported facts at this replay time.</p>}
      </CollapsibleContent>
    </Collapsible>
  );
}
