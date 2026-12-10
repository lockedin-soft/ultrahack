import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import scenarioClaims from '../../../data/ontology/scenario-claims.json';
import { minutes } from './grid-adapter';
import type { Scenario } from './incident-timeline';
import { readStationEvidence, reportSource, reportTime, sourceTime, type FactEvidence, type FactSnapshot, type FactValue } from './winter-storm-facts';

const propertyLabels: Record<string, string> = {
  incident_event: 'Incident',
  operating_status: 'Operating status',
  interrupted_load_mw: 'Interrupted load (MW)',
};

const reporterNames: Record<string, string> = {
  'michiel.de.smet@elia.example': 'Michiel De Smet',
  'kristof.aerts@elia.example': 'Kristof Aerts',
};

const exerciseDateTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Brussels',
});

function fixtureReports(scenario: Pick<Scenario, 'id' | 'date'>, subjectRef: string, minute: number): FactEvidence[] {
  return scenarioClaims.flatMap((claim, index) => {
    if (claim.subject_ref !== subjectRef || claim.scenario_id !== `SYN-2027-${scenario.id}`) return [];
    const availableAt = Math.max(Date.parse(claim.recorded_at), Date.parse(claim.observed_at));
    const [date, time] = exerciseDateTime.format(new Date(availableAt)).split(' ');
    if (date > scenario.date || (date === scenario.date && minutes(time) > minute)) return [];
    return [{ ...claim, id: String(index), subject_id: claim.subject_ref, provenance: {
      ...claim.provenance, source_available_at: claim.recorded_at,
      attribution: { reported: reporterNames[claim.source_id] },
    } }];
  });
}

function formatValue(value: FactValue) {
  if (value === null) return 'Unknown';
  return typeof value === 'string' ? value.replaceAll('_', ' ') : String(value);
}

function StationReports({ snapshot, subjectRef }: { snapshot: FactSnapshot; subjectRef: string }) {
  const [result, setResult] = useState<{ snapshot: FactSnapshot; reports: FactEvidence[] | null }>();
  const [attempt, setAttempt] = useState(0);
  const reports = result?.snapshot === snapshot ? result.reports : undefined;

  useEffect(() => {
    const controller = new AbortController();
    readStationEvidence(snapshot, subjectRef, controller.signal).then((reports) => {
      if (!controller.signal.aborted) setResult({ snapshot, reports });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ snapshot, reports: null });
    });
    return () => controller.abort();
  }, [snapshot, subjectRef, attempt]);

  if (reports === undefined) return <p role="status" className="text-muted-foreground">Loading reported facts…</p>;
  if (reports === null) return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-muted-foreground">
      Reported facts are unavailable.
      <Button variant="outline" size="xs" onClick={() => { setResult(undefined); setAttempt((value) => value + 1); }}>Retry</Button>
    </div>
  );
  return <ReportList reports={reports} />;
}

function ReportList({ reports, logged }: { reports: FactEvidence[]; logged?: boolean }) {
  if (!reports.length) return <p className="text-muted-foreground">No reported facts at this replay time.</p>;

  const groups = new Map<string, FactEvidence[]>();
  for (const report of reports) {
    const { citation, file, message_id } = report.provenance;
    const key = citation?.record_id ?? (file ? JSON.stringify([file, message_id, report.source_id, sourceTime(report)]) : report.id);
    const group = groups.get(key) ?? [];
    group.push(report);
    groups.set(key, group);
  }

  return (
    <ul className="grid gap-2">
      {Array.from(groups, ([key, [report, ...otherFacts]]) => {
        const reportedAt = sourceTime(report);
        const timestamp = reportedAt ?? report.observed_at;
        const source = reportSource(report);
        const timeLabel = logged ? 'Logged' : reportedAt ? 'Source time' : 'Observed';
        return (
          <li key={key} className="grid gap-1.5 rounded-md border bg-card p-2.5">
            <dl className="grid gap-1">
              {[report, ...otherFacts].map((fact) => (
                <div key={fact.id}>
                  <dt className="inline font-medium text-foreground">
                    {propertyLabels[fact.property] ?? fact.property.replaceAll('_', ' ')}
                  </dt>
                  <dd className="inline text-foreground">{' · '}{formatValue(fact.value)}</dd>
                  {fact.provenance.impact && <dd>{fact.provenance.impact}</dd>}
                </div>
              ))}
            </dl>
            {report.provenance.citation?.quote && (
              <blockquote className="wrap-anywhere text-text-secondary">{report.provenance.citation.quote}</blockquote>
            )}
            <p className="wrap-anywhere text-muted-foreground">
              Reported by {source} · {timeLabel} <time dateTime={timestamp}>{reportTime(timestamp)}</time>
            </p>
          </li>
        );
      })}
    </ul>
  );
}

type AssetFactsProps = {
  subjectRef: string;
} & (
  | { snapshot?: FactSnapshot; failed: boolean }
  | { scenario: Pick<Scenario, 'id' | 'date'>; minute: number }
);

export function AssetFacts(props: AssetFactsProps) {
  const [open, setOpen] = useState(false);
  const { subjectRef } = props;
  let content;
  if (open) {
    if ('scenario' in props) {
      content = <ReportList reports={fixtureReports(props.scenario, subjectRef, props.minute)} logged />;
    } else if (props.snapshot) {
      content = <StationReports snapshot={props.snapshot} subjectRef={subjectRef} />;
    } else {
      content = <p role="status" className="text-muted-foreground">{props.failed ? 'Reported facts are unavailable.' : 'Loading reported facts…'}</p>;
    }
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/reports border-t border-line-strong pt-2">
      <CollapsibleTrigger asChild>
        <Button size="sm" className="w-full justify-between">
          Reported facts
          <ChevronDown aria-hidden="true" className="transition-transform group-data-[state=open]/reports:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 text-xs">{content}</CollapsibleContent>
    </Collapsible>
  );
}
