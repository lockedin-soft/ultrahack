import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CitationPreview } from '@/components/CitationPreview';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { readStationEvidence, reportAuthor, reportCitation, reportSource, reportTime, sourceTime, type FactEvidence, type FactSnapshot, type FactValue } from './winter-storm-facts';

const propertyLabels: Record<string, string> = {
  incident_event: 'Incident',
  operating_status: 'Operating status',
  interrupted_load_mw: 'Interrupted load (MW)',
};

function formatValue(value: FactValue) {
  if (value === null) return 'Unknown';
  return typeof value === 'string' ? value.replaceAll('_', ' ') : String(value);
}

function StationReports({ snapshot, subjectRef }: { snapshot: FactSnapshot; subjectRef: string }) {
  const [result, setResult] = useState<{ snapshot: FactSnapshot; reports: FactEvidence[] | null }>();
  const reports = result?.snapshot === snapshot ? result.reports : undefined;

  useEffect(() => {
    const controller = new AbortController();
    readStationEvidence(snapshot, subjectRef, controller.signal).then((reports) => {
      if (!controller.signal.aborted) setResult({ snapshot, reports });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ snapshot, reports: null });
    });
    return () => controller.abort();
  }, [snapshot, subjectRef]);

  if (reports === undefined) return <p role="status" className="text-muted-foreground">Loading reported facts…</p>;
  if (reports === null) return <p role="status" className="text-muted-foreground">Reported facts are unavailable.</p>;
  return <ReportList reports={reports} />;
}

function ReportList({ reports }: { reports: FactEvidence[] }) {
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
        const citation = reportCitation(report, reportTime(timestamp));
        const author = reportAuthor(report);
        const source = citation?.label ?? reportSource(report);
        const timeLabel = reportedAt ? 'Source time' : 'Observed';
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
              {author ? `Reported by ${author}` : source} · {timeLabel} <time dateTime={timestamp}>{reportTime(timestamp)}</time>
            </p>
            {citation && <CitationPreview citation={citation} className="justify-self-start" />}
          </li>
        );
      })}
    </ul>
  );
}

export function AssetFacts({ subjectRef, snapshot, failed }: { subjectRef: string; snapshot?: FactSnapshot; failed: boolean }) {
  const [open, setOpen] = useState(false);
  let content;
  if (open) {
    if (snapshot) {
      content = <StationReports snapshot={snapshot} subjectRef={subjectRef} />;
    } else {
      content = <p role="status" className="text-muted-foreground">{failed ? 'Reported facts are unavailable.' : 'Loading reported facts…'}</p>;
    }
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/reports border-t border-line-strong pt-2">
      <CollapsibleTrigger asChild>
        <Button size="sm" variant="outline" className="w-full justify-between">
          Reported facts
          <ChevronDown aria-hidden="true" className="transition-transform group-data-[state=open]/reports:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 text-sm">{content}</CollapsibleContent>
    </Collapsible>
  );
}
