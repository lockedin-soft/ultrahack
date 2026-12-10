import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { clockOf } from './model';
import {
  defaultTopicKnowledgeTime, readIncidentTopics, readTopicPassage,
  type Topic, type TopicPassage, type TopicSnapshot, type TopicStatus,
} from './incident-topic-api';

const labels: Record<TopicStatus, string> = {
  confirmed: 'Confirmed', unconfirmed: 'Unconfirmed', disputed: 'Disputed',
  superseded: 'Superseded', retracted: 'Retracted',
};

const sourceTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels',
});

function Status({ status }: { status: TopicStatus }) {
  return <Badge variant={status === 'disputed' ? 'conflict' : 'outline'} size="tag">{labels[status]}</Badge>;
}

function groupReports(passages: TopicPassage[]) {
  const groups = new Map<string, Map<string, TopicPassage>>();
  for (const passage of passages) {
    const report = groups.get(passage.record_id) ?? new Map<string, TopicPassage>();
    report.set(passage.id, passage);
    groups.set(passage.record_id, report);
  }
  return [...groups.values()].reverse().map((report) => [...report.values()]);
}

export function IncidentTopics({ tab, date, now, token, onOpen }: {
  tab: string;
  date: string;
  now: number;
  token?: string;
  onOpen: () => void;
}) {
  const [knowledge, setKnowledge] = useState(defaultTopicKnowledgeTime);
  const knownAt = Date.parse(`${knowledge}Z`);
  // The S1 exercise takes place in January in Brussels. Match the clock's minute stops.
  const validAt = `${date}T${clockOf(now)}:00+01:00`;
  const [result, setResult] = useState<{
    validAt: string; knownAt: number; token?: string;
    data: TopicSnapshot | 'unavailable' | 'unmapped' | 'ambiguous';
  }>();
  const [attempt, setAttempt] = useState(0);
  const [topicId, setTopicId] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!Number.isFinite(knownAt)) return;
    const controller = new AbortController();
    const publish = (data: NonNullable<typeof result>['data']) => {
      if (!controller.signal.aborted) setResult({ validAt, knownAt, token, data });
    };
    readIncidentTopics(tab, { valid_at: validAt, known_at: new Date(knownAt).toISOString() }, token, controller.signal)
      .then(publish, () => publish('unavailable'));
    return () => controller.abort();
  }, [tab, validAt, knownAt, token, attempt]);

  const data = result?.validAt === validAt && result.knownAt === knownAt && result.token === token ? result.data : undefined;
  const partial = typeof data === 'object' && data.projection_status === 'partial';
  const needsRegeneration = typeof data === 'object' && data.projection_status === 'needs_regeneration';
  const snapshot = typeof data === 'object' && data.projection_ready ? data : undefined;
  const selected = snapshot?.topics.find(({ id }) => id === topicId);
  useEffect(() => {
    if (selected) heading.current?.focus({ preventScroll: true });
  }, [selected?.id]);

  function closeTopic() {
    setTopicId(undefined);
    requestAnimationFrame(() => opener.current?.focus());
  }

  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl" id="incident-topics-heading">Topics</h2>
        <div className="grid gap-1">
          <label htmlFor="topic-knowledge" className="text-ui text-muted-foreground">Knowledge cutoff (UTC)</label>
          <Input id="topic-knowledge" type="datetime-local" value={knowledge}
            onChange={(event) => { onOpen(); setKnowledge(event.target.value); }} />
        </div>
      </header>
      {snapshot?.topics.length ? (
        <div className={cn('grid items-start gap-5', selected && 'compact:grid-cols-2')}>
          <ul aria-labelledby="incident-topics-heading" className={cn('divide-y rounded-md border bg-card', selected && 'hidden compact:block')}>
            {snapshot.topics.map((topic) => {
              const count = new Set(topic.evidence.map(({ record_id }) => record_id)).size;
              return (
                <li key={topic.id}>
                  <Pressable aria-expanded={selected?.id === topic.id}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left hover:bg-accent aria-expanded:bg-accent narrow:px-4"
                    onClick={(event) => {
                      opener.current = event.currentTarget;
                      onOpen();
                      if (selected?.id === topic.id) closeTopic();
                      else setTopicId(topic.id);
                    }}>
                    <span className="grid min-w-0 justify-items-start gap-1">
                      <span className="text-sm font-medium wrap-anywhere">{topic.title}</span>
                      <span className="text-ui text-text-secondary wrap-anywhere">{topic.summary[0]?.text ?? 'No eligible state reported'}</span>
                      <Status status={topic.status} />
                    </span>
                    <span className="flex items-center gap-2 whitespace-nowrap text-ui text-muted-foreground">
                      {count} {count === 1 ? 'report' : 'reports'} <ChevronRight className="size-4" aria-hidden="true" />
                    </span>
                  </Pressable>
                </li>
              );
            })}
          </ul>
          {selected && <TopicDetail key={selected.id} topic={selected} snapshot={snapshot} token={token}
            heading={heading} onClose={closeTopic} />}
        </div>
      ) : (
        <div className="grid justify-items-start gap-2 rounded-md border p-4 text-sm text-muted-foreground">
          <p role="status">{!Number.isFinite(knownAt) ? 'Enter a knowledge cutoff to load topics.'
            : !data ? 'Loading topics…'
            : data === 'ambiguous' ? 'Multiple incident records match this dashboard card.'
            : data === 'unmapped' ? 'No matching incident record at this replay time.'
            : data === 'unavailable' ? 'Topics are unavailable.'
            : needsRegeneration ? 'The topic projection needs to be rebuilt.'
            : partial ? 'Topic processing is incomplete at this replay time.'
            : !data.projection_ready ? 'The topic projection has not been generated.'
            : 'No topics reported by this replay time.'}</p>
          {(data === 'unavailable' || partial || needsRegeneration)
            && <Button variant="outline" size="sm" onClick={() => { setResult(undefined); setAttempt((previous) => previous + 1); }}>Retry</Button>}
        </div>
      )}
    </div>
  );
}

function TopicDetail({ topic, snapshot, token, heading, onClose }: {
  topic: Topic;
  snapshot: TopicSnapshot;
  token?: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onClose: () => void;
}) {
  const [sourceId, setSourceId] = useState<string>();
  const sourceSelected = topic.evidence.some(({ id }) => id === sourceId) ? sourceId : undefined;
  const reports = groupReports(topic.evidence);

  return (
    <section aria-labelledby="incident-topic-title" className="grid min-w-0 gap-4 rounded-md border bg-strip p-3 narrow:p-4">
      <Button variant="ghost" size="sm" className="justify-self-start" onClick={onClose}><ArrowLeft />Back to topics</Button>
      <div className="grid justify-items-start gap-2">
        <h3 id="incident-topic-title" ref={heading} tabIndex={-1} className="text-xl outline-none wrap-anywhere">{topic.title}</h3>
        <Status status={topic.status} />
      </div>
      <div className="grid gap-2">
        <h4 className="text-sm font-medium">Current reported state</h4>
        {!topic.summary.length && <p className="text-sm text-muted-foreground">No eligible state reported.</p>}
        {topic.summary.map((state) => (
          <div key={state.key} className="grid gap-2 rounded-md border bg-card p-3">
            <p className="text-ui capitalize text-muted-foreground">{state.key.replace(/[_-]+/g, ' ')}</p>
            <p className="text-sm wrap-anywhere">{state.text}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Status status={state.status} />
              <Button variant="outline" size="sm" onClick={() => setSourceId(state.source_id)}><FileText />View supporting passage</Button>
            </div>
          </div>
        ))}
      </div>
      {sourceSelected && <SourceDetail key={sourceSelected} snapshot={snapshot} topicId={topic.id} sourceId={sourceSelected}
        token={token} />}
      <div className="grid gap-2">
        <h4 className="text-sm font-medium">Source reports</h4>
        <ol className="grid gap-2">
          {reports.map(([report, ...passages]) => (
            <li key={report.record_id} className="grid gap-2 rounded-md border bg-card p-3">
              <ReportIdentity report={report} />
              {[report, ...passages].map((passage) => (
                <div key={passage.id} className="grid gap-2 border-t pt-2">
                  <blockquote className="whitespace-pre-wrap text-sm wrap-anywhere">{passage.quote}</blockquote>
                  <div className="flex flex-wrap items-center gap-2">
                    <Status status={passage.status} />
                    <Button variant="ghost" size="sm" onClick={() => setSourceId(passage.id)}><FileText />View exact passage</Button>
                  </div>
                </div>
              ))}
            </li>
          ))}
        </ol>
      </div>
      {topic.conflicts.length > 0 && (
        <div className="grid gap-2">
          <h4 className="text-sm font-medium">Claim disputes</h4>
          <ul className="grid gap-2">
            {topic.conflicts.map((conflict) => (
              <li key={conflict.id} className="grid justify-items-start gap-2 rounded-md border bg-card p-3 text-ui">
                <Badge variant="conflict" className="capitalize">{conflict.status}</Badge>
                {conflict.resolution?.reason && <p>{conflict.resolution.reason}</p>}
                {topic.evidence.filter(({ claim_ids }) => claim_ids.some((id) => conflict.claim_ids.includes(id)))
                  .map((passage) => (
                    <Button key={passage.id} variant="outline" size="sm" onClick={() => setSourceId(passage.id)}>
                      <FileText />{passage.locator}
                    </Button>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ReportIdentity({ report, exact = false }: { report: TopicPassage; exact?: boolean }) {
  return (
    <div className="grid gap-1 text-ui wrap-anywhere">
      <p className="font-medium">{exact ? report.path : report.path.split('/').at(-1)} · {report.record_locator}</p>
      {exact && report.locator !== report.record_locator && <p className="text-muted-foreground">{report.locator}</p>}
      <p className="text-text-secondary">
        {[report.channel, report.reporter, report.role].filter(Boolean).join(' · ')}
      </p>
      <time className="text-muted-foreground" dateTime={report.source_time}>{sourceTime.format(new Date(report.source_time))} Brussels</time>
    </div>
  );
}

function SourceDetail({ snapshot, topicId, sourceId, token }: {
  snapshot: TopicSnapshot;
  topicId: string;
  sourceId: string;
  token?: string;
}) {
  const [result, setResult] = useState<{ snapshot: TopicSnapshot; token?: string; passage: TopicPassage | null }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const passage = result?.snapshot === snapshot && result.token === token ? result.passage : undefined;
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const publish = (passage: TopicPassage | null) => {
      if (!controller.signal.aborted) setResult({ snapshot, token, passage });
    };
    readTopicPassage(snapshot, topicId, sourceId, token, controller.signal).then(publish, () => publish(null));
    return () => controller.abort();
  }, [snapshot, topicId, sourceId, token]);

  return (
    <section aria-labelledby="topic-source-heading" className="grid gap-2 rounded-md border bg-card p-3">
      <h4 ref={heading} tabIndex={-1} id="topic-source-heading" className="text-sm font-medium outline-none">Exact source passage</h4>
      {passage ? (
        <>
          <ReportIdentity report={passage} exact />
          <blockquote className="whitespace-pre-wrap text-sm wrap-anywhere">{passage.quote}</blockquote>
          <Status status={passage.status} />
        </>
      ) : <p className="text-sm text-muted-foreground" role="status">{passage === null ? 'Source passage is unavailable.' : 'Loading source passage…'}</p>}
    </section>
  );
}
