import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { CitationPreview } from '@/components/CitationPreview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Pressable } from '@/components/ui/pressable';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { SourceKind } from '@/incident/model';
import { SOURCE_ICON } from '@/incident/TimelineLog';
import { cn } from '@/lib/utils';
import type { ReportedFact } from '@/map/winter-storm-facts';
import { valueText, type ActivityFact } from './winter-storm/backend-replay';
import type { FactReport } from './winter-storm/backend-replay';

const sourceLabels: Record<SourceKind, string> = {
  log: 'Report', action: 'Action', chat: 'Chat', email: 'Email', call: 'Call',
  transcript: 'Briefing', note: 'Note', social: 'Social', press: 'Press',
};

function reportCount(count: number) {
  return `${count} ${count === 1 ? 'report' : 'reports'}`;
}

function FactStatus({ status, tripTimes }: { status?: string; tripTimes?: [string, string] }) {
  return status && <Badge variant={status === 'Disputed' ? 'conflict' : 'outline'} shape="square" size="tag">
    {status}{tripTimes && ' · Trip time ' + tripTimes.join(' vs ')}
  </Badge>;
}

function Report({ report, summarizes }: { report: FactReport; summarizes: boolean }) {
  const Icon = SOURCE_ICON[report.kind];
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-md border bg-card p-3 narrow:p-4">
      <span className="grid size-7 place-items-center rounded-sm bg-secondary text-text-secondary">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <article className="grid min-w-0 gap-2">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
          <h4 className="text-sm font-medium wrap-anywhere">{report.source}</h4>
          <time className="t text-ui text-muted-foreground">{report.at}</time>
          <dl className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-ui text-text-secondary">
            <div className="min-w-0 wrap-anywhere">
              <dt className="inline text-muted-foreground">Source:</dt>{' '}
              <dd className="inline">{sourceLabels[report.kind]}</dd>
            </div>
            {report.reporter && (
              <div className="min-w-0 wrap-anywhere">
                <dt className="inline text-muted-foreground">Reported by:</dt>{' '}
                <dd className="inline">{report.reporter}</dd>
              </div>
            )}
          </dl>
          {(summarizes || report.hidden) && (
            <div className="col-span-2 flex flex-wrap gap-1">
              {summarizes && <Badge variant="outline" shape="square" size="tag">Basis for summary</Badge>}
              {report.hidden && <Badge variant="unknown" shape="square" size="tag">Hidden workbook row</Badge>}
            </div>
          )}
        </header>
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">{report.message}</p>
        {report.citation && <CitationPreview citation={report.citation} className="justify-self-start" />}
      </article>
    </li>
  );
}

export function ActivityFacts({ time, facts: history, current, reportStatus, onOpen }: {
  time: string;
  facts: ActivityFact[];
  current: readonly ReportedFact[];
  reportStatus: 'loading' | 'unavailable' | 'ready';
  onOpen: () => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [source, setSource] = useState('all');
  const opener = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const currentByKey = new Map(current.map((fact) => [fact.fact_key, fact]));
  const facts = history.map((fact) => {
    const reading = currentByKey.get(fact.id);
    const raised = fact.conflicts.filter(({ openedAt }) => openedAt <= time);
    const open = raised.filter(({ resolvedAt }) => !resolvedAt || time < resolvedAt);
    return { ...fact, reports: fact.reports.filter(({ at }) => at <= time),
      reading: reading && { value: valueText(reading.value), reportId: reading.claim_id },
      status: open.length ? 'Disputed' : raised.length ? 'Resolved' : undefined,
      tripTimes: (open.length ? open : raised).find((conflict) => conflict.tripTimes)?.tripTimes };
  });
  const selected = facts.find(({ id }) => id === selectedId);
  const needle = query.trim().toLowerCase();
  const visible = facts.filter((fact) => fact.reports.length &&
    [fact.title, fact.subject, fact.reading?.value].some((value) => value?.toLowerCase().includes(needle)));
  const availableSources = new Set(selected?.reports.map(({ kind }) => kind));
  const activeSource = [...availableSources].some((kind) => kind === source) ? source : 'all';
  const reports = selected?.reports.filter(({ kind }) => activeSource === 'all' || activeSource === kind) ?? [];
  const headingId = 'activity-fact-detail-title';
  const detailId = 'activity-fact-detail';

  useEffect(() => {
    if (selectedId) heading.current?.focus();
    else if (opener.current) {
      if (opener.current.isConnected) opener.current.focus();
      else search.current?.focus();
      opener.current = null;
    }
  }, [selectedId]);

  return (
    <div className={cn('grid items-start gap-5', selected && 'compact:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
      <section aria-labelledby="activity-facts-title" className={cn('min-w-0', selected && 'hidden compact:block')}>
        <div className="mb-3 grid gap-2">
          <h2 id="activity-facts-title" className="text-xl">Facts</h2>
          <InputGroup>
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput ref={search} aria-label="Find a fact" placeholder="Find a fact" value={query} onChange={(event) => setQuery(event.target.value)} />
          </InputGroup>
        </div>
        {visible.length ? (
          <ul className="divide-y rounded-md border bg-card">
            {visible.map((fact) => (
              <li key={fact.id}>
                <Pressable
                  aria-expanded={fact.id === selectedId}
                  aria-controls={fact.id === selectedId ? detailId : undefined}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-3 text-left hover:bg-accent aria-expanded:bg-accent narrow:px-4"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setSource('all');
                    setSelectedId(fact.id === selectedId ? undefined : fact.id);
                    onOpen();
                  }}>
                  <span className="grid min-w-0 gap-1">
                    <span className="text-sm font-medium wrap-anywhere">{fact.title}</span>
                    {fact.reading && <span className="text-ui wrap-anywhere text-text-secondary">{fact.reading.value}</span>}
                    <FactStatus status={fact.status} />
                  </span>
                  <span className="text-ui text-muted-foreground whitespace-nowrap">{reportCount(fact.reports.length)}</span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </Pressable>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-md border p-4 text-sm text-muted-foreground" role="status">
          {reportStatus === 'loading' ? 'Loading reports…' : reportStatus === 'unavailable' ? 'Reports are unavailable.'
            : facts.some(({ reports }) => reports.length) ? 'No facts match your search.' : 'No facts reported by this replay time.'}
        </p>}
      </section>

      {selected && (
        <section id={detailId} aria-labelledby={headingId} className="grid min-w-0 gap-4 rounded-md border bg-strip p-3 narrow:p-4">
          <Button variant="ghost" size="sm" onClick={() => setSelectedId(undefined)} className="justify-self-start compact:hidden">
            <ArrowLeft /> Back to facts
          </Button>
          <div className="flex items-start justify-between gap-2">
            <div className="grid min-w-0 gap-1">
              <h2 id={headingId} ref={heading} tabIndex={-1} className="text-xl outline-none wrap-anywhere">{selected.title}</h2>
              {selected.reading && <p className="text-sm text-text-secondary">{selected.reading.value}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-ui text-muted-foreground">Reports through {time}</p>
                <FactStatus status={selected.reports.length ? selected.status : undefined} tripTimes={selected.tripTimes} />
              </div>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setSelectedId(undefined)} aria-label="Close fact details"
              className="hidden shrink-0 compact:inline-flex"><X /></Button>
          </div>
          {selected.reports.length ? <>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="activity-report-source" className="text-ui text-text-secondary">Source type</label>
              <Select value={activeSource} onValueChange={setSource}>
                <SelectTrigger id="activity-report-source" size="sm"><SelectValue /></SelectTrigger>
                <SelectContent position="popper" className="font-display-scope">
                  <SelectItem value="all">All sources</SelectItem>
                  {([...availableSources]).sort((a, b) => sourceLabels[a].localeCompare(sourceLabels[b])).map((kind) =>
                    <SelectItem key={kind} value={kind}>{sourceLabels[kind]}</SelectItem>)}
                </SelectContent>
              </Select>
              <span className="ml-auto text-ui text-muted-foreground" role="status">{reportCount(reports.length)}</span>
            </div>
            <ol aria-label="Related reports, newest first" tabIndex={0} className="grid gap-2 compact:max-h-[50dvh] compact:overflow-y-auto">
              {reports.map((report) => <Report key={report.id} report={report} summarizes={report.id === selected.reading?.reportId} />)}
            </ol>
          </> : <p className="text-sm text-muted-foreground" role="status">No reports for this fact at the selected replay time.</p>}
        </section>
      )}
    </div>
  );
}
