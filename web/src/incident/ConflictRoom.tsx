import { useState } from 'react';
import { ArrowRight, CircleCheck, GitFork, MessageSquare, RotateCcw, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { conflictAt, type ConflictState, type HistoryEntry, type ResolutionBody, type Reviewer } from './conflict-review';
import { clockOf, type Incident, type IncidentConflict } from './model';
import { addReviewEvent } from './review-store';
import { useReviews } from './review-context';

const VERSION = ['A', 'B'];

/**
 * Resolving one conflict: a room lead picks one of the two versions, gives a reason and resolves it.
 * A later report that contradicts the resolution reopens it. The history keeps who resolved it and when.
 */
export function ConflictRoom({ conflictId, onClose, onOpenIncident }: {
  conflictId?: string;
  onClose: () => void;
  onOpenIncident: (id: string) => void;
}) {
  const { crisis } = useReviews();
  const incident = crisis.incidents.find(({ conflicts }) => conflicts.some(({ id }) => id === conflictId));
  const conflict = incident?.conflicts.find(({ id }) => id === conflictId);
  return (
    <Sheet open={Boolean(conflict)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="font-display-scope w-full gap-0 overflow-y-auto p-0 data-[side=right]:narrow:max-w-xl">
        {incident && conflict && <Room key={conflict.id} incident={incident} conflict={conflict} onOpenIncident={() => { onClose(); onOpenIncident(incident.id); }} />}
      </SheetContent>
    </Sheet>
  );
}

function Room({ incident, conflict, onOpenIncident }: { incident: Incident; conflict: IncidentConflict; onOpenIncident: () => void }) {
  const { events, people, roster, now, actingAs, setActingAs } = useReviews();
  const state = conflictAt(conflict, events, people, now);
  const me = people.get(actingAs);
  const lead = !conflict.backend && Boolean(me?.lead);
  const act = (body: ResolutionBody) => addReviewEvent({ ...body, conflict: conflict.id, at: clockOf(now), by: actingAs });
  const name = (id: string) => people.get(id)?.name ?? id;

  return (
    <div className="grid gap-4 pb-6">
      <SheetHeader className="gap-2 border-b bg-strip px-4 pt-4 pb-3 pr-12">
        <p className="flex items-center gap-1.5 text-2xs text-iq-conflict"><GitFork aria-hidden="true" className="size-3.5" />Conflict · {incident.title}</p>
        <SheetTitle className="font-heading text-lg leading-snug">{conflict.subject}: {conflict.property.toLowerCase()}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-2 text-2xs">
          <StatusBadge state={state} />
          {state.resolution && <span>by {name(state.resolution.by)}</span>}
          {state.reopenedBy && <span>New information at <span className="t">{state.reopenedBy.at}</span> contradicts the last resolution.</span>}
        </SheetDescription>
      </SheetHeader>

      {!conflict.backend && <section aria-label="You" className="flex flex-wrap items-center gap-2 px-4">
        <span className="text-2xs text-muted-foreground">Acting as</span>
        <Select value={actingAs} onValueChange={setActingAs}>
          <SelectTrigger size="sm" className="min-w-56" aria-label="Person you act as"><SelectValue /></SelectTrigger>
          <SelectContent className="font-display-scope">
            {roster.map((person) => <SelectItem key={person.id} value={person.id}>{person.name} · {person.cell}{person.lead ? ' · lead' : ''}</SelectItem>)}
          </SelectContent>
        </Select>
        {lead
          ? <Badge variant="outline" shape="square" size="tag"><ShieldCheck />Room lead</Badge>
          : <span className="text-2xs text-muted-foreground">Not a room lead</span>}
      </section>}

      {state.resolution
        ? <Resolved conflict={conflict} state={state} lead={lead} name={name} onReopen={(reason) => act({ kind: 'reopen', reason })} />
        : <Resolve conflict={conflict} state={state} lead={lead} onResolve={(version, reason) => act({ kind: 'resolve', version, reason })} />}

      {(conflict.impact || conflict.suggestion) && (
        <section aria-label="Context" className="mx-4 grid gap-1 rounded-md border px-3 py-2 text-xs">
          {conflict.impact && <p className="text-text-tertiary"><span className="text-muted-foreground">Why it matters · </span>{conflict.impact}</p>}
          {conflict.suggestion && !state.resolution && <p className="text-text-secondary"><span className="text-iq-conflict">Suggested · </span>{conflict.suggestion}</p>}
        </section>
      )}

      <History conflict={conflict} history={state.history} name={name} />

      <div className="px-4">
        <Button size="sm" variant="ghost" onClick={onOpenIncident}>Open the incident<ArrowRight /></Button>
      </div>
    </div>
  );
}

function StatusBadge({ state }: { state: ConflictState }) {
  if (state.resolution) return <Badge variant="normal" shape="square" size="tag"><CircleCheck />Resolved {state.resolution.at}</Badge>;
  return <Badge variant="conflict" shape="square" size="tag">{state.resolutions.length ? 'Reopened' : 'Open'}</Badge>;
}

/** One version: its value, where it comes from, and the later reports that back it. */
function Version({ conflict, index, state, chosen, selectable }: {
  conflict: IncidentConflict; index: 0 | 1; state: ConflictState; chosen?: boolean; selectable?: boolean;
}) {
  const report = conflict.reports[index];
  const later = state.later[index];
  const body = (
    <>
      <p className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span>Version {VERSION[index]} · <span className="t">{report.at}</span></span>
        {chosen && <Badge variant="normal" shape="square" size="tag"><CircleCheck />Chosen</Badge>}
      </p>
      <p className={cn('t text-title leading-tight', chosen === false ? 'text-text-tertiary line-through' : 'text-foreground')}>{report.value}</p>
      <p className="text-2xs break-words text-text-tertiary">{report.source}</p>
      {later.length > 0 && (
        <p className="text-3xs text-muted-foreground">Backed later by {later.map(({ source, at }) => `${source} (${at})`).join('; ')}</p>
      )}
    </>
  );
  if (!selectable) {
    return <div className={cn('grid content-start gap-1.5 rounded-md border bg-card p-3', chosen && 'border-op-normal')}>{body}</div>;
  }
  return (
    <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-md border bg-card p-3 has-data-[state=checked]:border-iq-conflict hover:border-line-strong">
      <RadioGroupItem value={String(index)} aria-label={`Version ${VERSION[index]}: ${report.value}`} className="mt-0.5" />
      <span className="grid content-start gap-1.5">{body}</span>
    </label>
  );
}

function Resolve({ conflict, state, lead, onResolve }: {
  conflict: IncidentConflict; state: ConflictState; lead: boolean; onResolve: (version: 0 | 1, reason: string) => void;
}) {
  const { roster } = useReviews();
  const [version, setVersion] = useState<string>('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const submit = () => {
    if (version === '') return setError('Choose the version that is right.');
    if (!reason.trim()) return setError('Give a reason, so others can follow the decision.');
    onResolve(Number(version) as 0 | 1, reason.trim());
    setVersion(''); setReason(''); setError(undefined);
  };
  const versions = ([0, 1] as const).map((index) => <Version key={index} conflict={conflict} index={index} state={state} selectable={lead} />);
  return (
    <section aria-labelledby="room-resolve" className="grid gap-2 px-4">
      <h3 id="room-resolve" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">{lead ? 'Choose the right version' : 'Two versions'}</h3>
      {lead ? (
        <>
          <RadioGroup value={version} onValueChange={(value) => { setVersion(value); setError(undefined); }} aria-label="Version" className="gap-2 compact:grid-cols-2">
            {versions}
          </RadioGroup>
          <Textarea value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} rows={2}
            aria-label="Reason" placeholder="Fluvius confirmed 38,000 in writing at 16:43" />
          {error && <p role="alert" className="text-2xs text-op-out-foreground">{error}</p>}
          <div><Button size="sm" onClick={submit}><CircleCheck />Resolve</Button></div>
        </>
      ) : (
        <>
          <div className="grid gap-2 compact:grid-cols-2">{versions}</div>
          <p className="rounded-md border border-dashed px-3 py-2 text-2xs text-muted-foreground">
            {conflict.backend ? 'This replay shows the recorded conflict evidence.'
              : `Only room leads resolve conflicts: ${roster.filter(({ lead: isLead }) => isLead).map(({ name, cell }) => `${name} (${cell})`).join(', ')}.`}
          </p>
        </>
      )}
    </section>
  );
}

function Resolved({ conflict, state, lead, name, onReopen }: {
  conflict: IncidentConflict; state: ConflictState; lead: boolean; name: (id: string) => string; onReopen: (reason: string) => void;
}) {
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const resolution = state.resolution!;
  return (
    <section aria-labelledby="room-resolved" className="grid gap-2 px-4">
      <div className="grid gap-2 compact:grid-cols-2">
        {([0, 1] as const).map((index) => <Version key={index} conflict={conflict} index={index} state={state}
          chosen={resolution.version === null ? undefined : index === resolution.version} />)}
      </div>
      <div className="grid gap-1.5 rounded-md border border-op-normal/50 bg-card p-3">
        <h3 id="room-resolved" className="text-ui font-semibold text-foreground">
          Resolved at <span className="t">{resolution.at}</span> by {name(resolution.by)}
        </h3>
        <p className="text-ui text-text-secondary">“{resolution.reason}”</p>
        {resolution.version !== null && <p className="text-3xs text-muted-foreground">
          It reopens by itself if a later report contradicts {conflict.reports[resolution.version].value}.
        </p>}
        {lead && (reopening ? (
          <div className="mt-1 grid gap-1.5">
            <Textarea value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} rows={2} aria-label="Why reopen" placeholder="A partner still quotes the old figure" autoFocus />
            {error && <p role="alert" className="text-2xs text-op-out-foreground">{error}</p>}
            <div className="flex gap-1.5">
              <Button size="xs" onClick={() => (reason.trim() ? onReopen(reason.trim()) : setError('Say why it reopens.'))}>Reopen</Button>
              <Button size="xs" variant="ghost" onClick={() => setReopening(false)}>Cancel</Button>
            </div>
          </div>
        ) : <div><Button size="sm" variant="outline" onClick={() => setReopening(true)}><RotateCcw />Reopen</Button></div>)}
      </div>
    </section>
  );
}

function History({ conflict, history, name }: { conflict: IncidentConflict; history: readonly HistoryEntry[]; name: (id: string) => string }) {
  const line = (entry: HistoryEntry) => {
    switch (entry.kind) {
      case 'raised': return <>Raised: two sources report different values.</>;
      case 'resolved': return <><span className="text-foreground">{name(entry.by)}</span> resolved it{entry.version !== null && (
        <> on <span className="t text-foreground">{conflict.reports[entry.version].value}</span></>
      )}: {entry.reason}</>;
      case 'reopened': return <><span className="text-foreground">{name(entry.by)}</span> reopened it: {entry.reason}</>;
      case 'report': return (
        <>
          New report: <span className="t text-foreground">{entry.report.value}</span> from {entry.report.source}
          {entry.effect === 'reopened' && <span className="text-iq-conflict"> · contradicts the resolution, reopened</span>}
          {entry.effect === 'agrees' && <span className="text-op-normal-foreground"> · agrees with the resolution</span>}
        </>
      );
    }
  };
  return (
    <section aria-labelledby="room-history" className="mx-4 grid gap-2">
      <h3 id="room-history" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">History</h3>
      <ol className="grid gap-2 border-l pl-3">
        {history.map((entry, index) => (
          <li key={index} className="grid gap-0.5 text-2xs text-text-secondary">
            <span><span className="t mr-2 text-muted-foreground">{entry.at}</span>{line(entry)}</span>
            {'source' in entry && entry.source && (
              <span className="flex items-start gap-1 pl-12 text-3xs text-muted-foreground">
                <MessageSquare aria-hidden="true" className="mt-0.5 size-3 shrink-0" /><span><span className="text-text-tertiary">{entry.source.label}</span> · “{entry.source.text}”</span>
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

export type { Reviewer };
