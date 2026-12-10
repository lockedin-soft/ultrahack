import { useState, type ReactNode } from 'react';
import { ArrowRight, Check, CircleCheck, CircleDot, GitFork, LogIn, LogOut, MessageSquare, RotateCcw, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { canConfirm, missing, reviewAt, STAGE_LABEL, type Review, type ReviewEvent, type ReviewEventBody, type Reviewer } from './conflict-review';
import { clockOf, type Incident, type IncidentConflict } from './model';
import { addReviewEvent } from './review-store';
import { initialsOf, useReviews } from './review-context';

const CLAIM = ['A', 'B', 'C', 'D'];

/**
 * The shared room of one conflict. Anyone can join, back a claim, propose a resolution, raise a check and confirm.
 * The conflict settles when enough people agree, one of them from another cell. Everything is stamped with the crisis clock.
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
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:narrow:max-w-xl">
        {incident && conflict && <Room key={conflict.id} incident={incident} conflict={conflict} onOpenIncident={() => { onClose(); onOpenIncident(incident.id); }} />}
      </SheetContent>
    </Sheet>
  );
}

function Room({ incident, conflict, onOpenIncident }: { incident: Incident; conflict: IncidentConflict; onOpenIncident: () => void }) {
  const { events, people, roster, now, actingAs, setActingAs } = useReviews();
  const review = reviewAt(conflict, events, people, now);
  const me = actingAs;
  const joined = review.participants.includes(me);
  const act = (body: ReviewEventBody) => addReviewEvent({ ...body, conflict: conflict.id, at: clockOf(now), by: me } as Parameters<typeof addReviewEvent>[0]);
  const value = (claim: number) => conflict.reports[claim]?.value ?? '—';

  return (
    <div className="grid gap-4 pb-6">
      <SheetHeader className="gap-2 border-b bg-strip px-4 pt-4 pb-3 pr-12">
        <p className="flex items-center gap-1.5 text-2xs text-iq-conflict"><GitFork aria-hidden="true" className="size-3.5" />Conflict · {incident.title}</p>
        <SheetTitle className="font-heading text-lg leading-snug">{conflict.subject}: {conflict.property.toLowerCase()}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-2 text-2xs">
          <Badge variant={review.settled ? 'normal' : 'conflict'} shape="square" size="tag">{STAGE_LABEL[review.stage]}{review.settled && ` ${review.settled.at}`}</Badge>
          <span>{conflict.audience === 'external' ? 'Goes outside Elia' : 'Internal'} · {review.quorum} people must agree, one from another cell</span>
        </SheetDescription>
        <Stepper review={review} />
      </SheetHeader>

      <section aria-label="You" className="flex flex-wrap items-center gap-2 px-4">
        <span className="text-2xs text-muted-foreground">Acting as</span>
        <Select value={me} onValueChange={setActingAs}>
          <SelectTrigger size="sm" className="min-w-56" aria-label="Person you act as"><SelectValue /></SelectTrigger>
          <SelectContent>
            {roster.map((person) => <SelectItem key={person.id} value={person.id}>{person.name} · {person.cell}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="ml-auto" />
        {joined
          ? <Button size="sm" variant="ghost" onClick={() => act({ kind: 'leave' })}><LogOut />Leave</Button>
          : <Button size="sm" variant="outline" onClick={() => act({ kind: 'join' })}><LogIn />Join</Button>}
      </section>

      <section aria-labelledby="room-people" className="grid gap-2 px-4">
        <h3 id="room-people" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">In this conflict · {review.participants.length}</h3>
        {review.participants.length
          ? <div className="flex flex-wrap gap-1.5">{review.participants.map((id) => <Person key={id} person={people.get(id)} you={id === me} named />)}</div>
          : <p className="text-ui text-muted-foreground">Nobody yet. Join to review the evidence.</p>}
      </section>

      <section aria-label="Claims" className="grid gap-2 px-4 compact:grid-cols-2">
        {conflict.reports.map((report, index) => (
          <Claim key={index} label={`Claim ${CLAIM[index]}`} report={report} backers={review.backers[index]}
            proposed={review.proposal?.claim === index && !review.settled} chosen={review.settled?.claim === index}
            backing={review.backers[index].includes(me)} settled={Boolean(review.settled)}
            onBack={() => act({ kind: 'back', claim: index })}
            onPropose={(reason) => act({ kind: 'propose', claim: index, reason })} />
        ))}
      </section>

      {review.settled
        ? <Settled review={review} value={value(review.settled.claim)} onReopen={(reason) => act({ kind: 'reopen', reason })} />
        : review.proposal && (
          <ProposalCard review={review} value={value(review.proposal.claim)} me={me}
            onConfirm={() => act({ kind: 'confirm', claim: review.proposal!.claim })}
            onDisagree={(reason) => act({ kind: 'disagree', reason })} />
        )}

      <Checks review={review} me={me} roster={roster}
        onAdd={(title, owner) => act({ kind: 'check', check: `c-${Date.now().toString(36)}`, title, owner })}
        onDone={(check, outcome, note) => act({ kind: 'check-done', check, outcome, note })} />

      {(conflict.impact || conflict.suggestion) && (
        <section aria-label="Context" className="mx-4 grid gap-1 rounded-md border px-3 py-2 text-xs">
          {conflict.impact && <p className="text-text-tertiary"><span className="text-muted-foreground">Why it matters · </span>{conflict.impact}</p>}
          {conflict.suggestion && !review.settled && <p className="text-text-secondary"><span className="text-iq-conflict">Suggested · </span>{conflict.suggestion}</p>}
        </section>
      )}

      <Activity review={review} conflict={conflict} people={people} onNote={(text) => act({ kind: 'note', text })} />

      <div className="px-4">
        <Button size="sm" variant="ghost" onClick={onOpenIncident}>Open the incident<ArrowRight /></Button>
      </div>
    </div>
  );
}

function Stepper({ review }: { review: Review }) {
  const steps = [
    { label: STAGE_LABEL.raised, done: true },
    { label: STAGE_LABEL.review, done: review.participants.length > 0 },
    { label: STAGE_LABEL.proposed, done: Boolean(review.proposal || review.settled) },
    { label: STAGE_LABEL.checking, done: review.checks.length > 0 },
    { label: STAGE_LABEL.settled, done: Boolean(review.settled) },
  ];
  return (
    <ol className="mt-1 grid grid-cols-5 gap-1" aria-label="Review stages">
      {steps.map(({ label, done }) => {
        const current = label === STAGE_LABEL[review.stage];
        return (
          <li key={label} aria-current={current ? 'step' : undefined}
            className={cn('border-t-2 pt-1 text-3xs', current ? 'border-iq-conflict text-iq-conflict' : done ? 'border-line-strong text-text-secondary' : 'border-border text-muted-foreground')}>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

export function Person({ person, you = false, named = false, size = 'md' }: { person?: Reviewer; you?: boolean; named?: boolean; size?: 'sm' | 'md' }) {
  const name = person?.name ?? 'Unknown';
  const chip = (
    <span aria-hidden={named} title={`${name}${person ? ` · ${person.role}, ${person.cell}` : ''}`}
      className={cn('flex shrink-0 items-center justify-center rounded-full border font-semibold', size === 'sm' ? 'size-5 text-3xs' : 'size-6 text-3xs',
        you ? 'border-primary bg-primary/15 text-primary' : 'border-line-strong bg-secondary text-text-secondary')}>
      {initialsOf(name)}
    </span>
  );
  if (!named) return chip;
  return (
    <span className="flex items-center gap-1.5 rounded-full border bg-card py-0.5 pr-2.5 pl-0.5 text-2xs text-text-secondary">
      {chip}{name}{you && <span className="text-primary">· you</span>}<span className="text-muted-foreground">{person?.cell}</span>
    </span>
  );
}

function Claim({ label, report, backers, proposed, chosen, backing, settled, onBack, onPropose }: {
  label: string;
  report: IncidentConflict['reports'][number];
  backers: readonly string[];
  proposed: boolean;
  chosen: boolean;
  backing: boolean;
  settled: boolean;
  onBack: () => void;
  onPropose: (reason: string) => void;
}) {
  const { people, actingAs } = useReviews();
  const [proposing, setProposing] = useState(false);
  return (
    <article className={cn('grid content-start gap-1.5 rounded-md border bg-card p-3', proposed && 'border-iq-conflict', chosen && 'border-op-normal')}>
      <p className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span>{label} · <span className="t">{report.at}</span></span>
        {proposed && <Badge variant="conflict" shape="square" size="tag">Proposed</Badge>}
        {chosen && <Badge variant="normal" shape="square" size="tag"><CircleCheck />Settled</Badge>}
      </p>
      <p className={cn('t text-title leading-tight', settled && !chosen ? 'text-text-tertiary line-through' : 'text-foreground')}>{report.value}</p>
      <p className="text-2xs break-words text-text-tertiary">{report.source}</p>
      <div className="mt-1 flex min-h-6 flex-wrap items-center gap-1">
        <span className="mr-1 text-3xs text-muted-foreground">Backed by</span>
        {backers.length ? backers.map((id) => <Person key={id} person={people.get(id)} you={id === actingAs} />) : <span className="text-3xs text-muted-foreground">nobody</span>}
      </div>
      {!settled && (
        proposing
          ? <ReasonForm label="Why is this the right value?" placeholder="Fluvius confirmed it in writing at 16:43" submit="Propose"
            onCancel={() => setProposing(false)} onSubmit={(reason) => { onPropose(reason); setProposing(false); }} />
          : (
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Button size="xs" variant={backing ? 'secondary' : 'outline'} aria-pressed={backing} onClick={onBack}><ThumbsUp />{backing ? 'You back this' : 'Back this'}</Button>
              {!proposed && <Button size="xs" variant="outline" onClick={() => setProposing(true)}>Propose as resolution</Button>}
            </div>
          )
      )}
    </article>
  );
}

function ProposalCard({ review, value, me, onConfirm, onDisagree }: {
  review: Review; value: string; me: string; onConfirm: () => void; onDisagree: (reason: string) => void;
}) {
  const { people } = useReviews();
  const [disagreeing, setDisagreeing] = useState(false);
  const proposal = review.proposal!;
  const slots = Math.max(0, review.quorum - review.agreed.length);
  return (
    <section aria-labelledby="room-proposal" className="mx-4 grid gap-2.5 rounded-md border border-iq-conflict/50 bg-card p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="room-proposal" className="text-ui font-semibold text-foreground">Resolution: use {value}</h3>
        <span className="t text-2xs text-text-secondary">{review.agreed.length} of {review.quorum} agree</span>
      </div>
      <p className="text-2xs text-muted-foreground">Proposed by {people.get(proposal.by)?.name} at <span className="t">{proposal.at}</span></p>
      <p className="text-ui text-text-secondary">“{proposal.reason}”</p>
      <ul className="flex flex-wrap items-center gap-1.5" aria-label="People who agree">
        {[{ by: proposal.by, at: proposal.at, via: 'proposed' }, ...proposal.confirmations].map(({ by, at, via }) => (
          <li key={by} className="flex items-center gap-1 text-3xs text-muted-foreground">
            <Person person={people.get(by)} you={by === me} />
            <span><span className="text-text-secondary">{people.get(by)?.cell}</span> · <span className="t">{at}</span>{via && via !== 'proposed' ? ' · by check' : via === 'proposed' ? ' · proposer' : ''}</span>
          </li>
        ))}
        {Array.from({ length: slots }, (_, index) => (
          <li key={`slot-${index}`} aria-label="Confirmation still needed"
            className="flex size-6 items-center justify-center rounded-full border border-dashed border-line-strong text-3xs text-muted-foreground">?</li>
        ))}
      </ul>
      <p className="text-2xs text-op-degraded-foreground">Still needed: {missing(review)}</p>
      {disagreeing
        ? <ReasonForm label="Why do you disagree?" placeholder="The written figure is older than the phone call" submit="Disagree"
          onCancel={() => setDisagreeing(false)} onSubmit={(reason) => { onDisagree(reason); setDisagreeing(false); }} />
        : (
          <div className="flex flex-wrap gap-1.5">
            {canConfirm(review, me)
              ? <Button size="sm" onClick={onConfirm}><Check />Confirm</Button>
              : <span className="flex items-center text-2xs text-muted-foreground">{proposal.by === me ? 'You proposed this. Others confirm it.' : 'You agree with this.'}</span>}
            <Button size="sm" variant="outline" onClick={() => setDisagreeing(true)}><ThumbsDown />Disagree</Button>
          </div>
        )}
    </section>
  );
}

function Settled({ review, value, onReopen }: { review: Review; value: string; onReopen: (reason: string) => void }) {
  const { people } = useReviews();
  const [reopening, setReopening] = useState(false);
  const settled = review.settled!;
  return (
    <section aria-labelledby="room-settled" className="mx-4 grid gap-2 rounded-md border border-op-normal/50 bg-card p-3">
      <h3 id="room-settled" className="flex items-center gap-1.5 text-ui font-semibold text-foreground">
        <CircleCheck aria-hidden="true" className="size-4 text-op-normal-foreground" />
        <span>Settled at <span className="t">{settled.at}</span>{`: ${value}`}</span>
      </h3>
      <p className="text-ui text-text-secondary">“{settled.reason}”</p>
      <p className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        Agreed by {settled.by.map((id) => <Person key={id} person={people.get(id)} named />)}
      </p>
      {reopening
        ? <ReasonForm label="Why reopen it?" placeholder="A partner still quotes the old figure" submit="Reopen"
          onCancel={() => setReopening(false)} onSubmit={(reason) => { onReopen(reason); setReopening(false); }} />
        : <div><Button size="sm" variant="outline" onClick={() => setReopening(true)}><RotateCcw />Reopen</Button></div>}
    </section>
  );
}

function Checks({ review, me, roster, onAdd, onDone }: {
  review: Review; me: string; roster: readonly Reviewer[];
  onAdd: (title: string, owner: string) => void;
  onDone: (check: string, outcome: 'confirms' | 'refutes', note?: string) => void;
}) {
  const { people } = useReviews();
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [error, setError] = useState<string>();
  const add = () => {
    if (!title.trim()) return setError('Say what should be checked.');
    if (!owner) return setError('Pick who checks it.');
    onAdd(title.trim(), owner);
    setTitle(''); setOwner(''); setError(undefined);
  };
  return (
    <section aria-labelledby="room-checks" className="mx-4 grid gap-2">
      <h3 id="room-checks" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">Checks · {review.checks.filter(({ done }) => !done).length} open</h3>
      {review.checks.length > 0 && (
        <ul className="grid divide-y divide-border rounded-md border bg-card">
          {review.checks.map((check) => (
            <li key={check.id} className="grid gap-1 px-3 py-2">
              <p className="flex items-start gap-2 text-ui text-foreground">
                {check.done
                  ? <CircleCheck aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', check.done.outcome === 'confirms' ? 'text-op-normal-foreground' : 'text-op-out-foreground')} />
                  : <CircleDot aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-op-degraded-foreground" />}
                {check.title}
              </p>
              <p className="pl-6 text-2xs text-muted-foreground">
                {people.get(check.owner)?.name}{check.owner === me && <span className="text-primary"> (you)</span>} · asked by {people.get(check.by)?.name} at <span className="t">{check.at}</span>
                {check.done && <> · {check.done.outcome === 'confirms' ? 'confirms the proposal' : 'refutes the proposal'} at <span className="t">{check.done.at}</span>{check.done.note && ` · ${check.done.note}`}</>}
              </p>
              {!check.done && (check.owner === me
                ? (
                  <div className="flex flex-wrap gap-1.5 pl-6">
                    <Button size="xs" variant="outline" onClick={() => onDone(check.id, 'confirms')}><Check />Done, confirms</Button>
                    <Button size="xs" variant="outline" onClick={() => onDone(check.id, 'refutes')}><X />Done, refutes</Button>
                  </div>
                )
                : <p className="pl-6 text-3xs text-muted-foreground">Waiting on {people.get(check.owner)?.name}. Act as them to complete it.</p>)}
            </li>
          ))}
        </ul>
      )}
      {!review.settled && (
        <div className="grid gap-1.5 rounded-md border border-dashed p-2.5">
          <div className="grid gap-1.5 compact:grid-cols-[minmax(0,1fr)_--spacing(52)]">
            <Input value={title} onChange={(e) => { setTitle(e.target.value); setError(undefined); }} placeholder="Ask Fluvius for the figure in writing" aria-label="What to check" />
            <Select value={owner} onValueChange={(value) => { setOwner(value); setError(undefined); }}>
              <SelectTrigger aria-label="Who checks it" className="w-full"><SelectValue placeholder="Who checks" /></SelectTrigger>
              <SelectContent>
                {roster.map((person) => <SelectItem key={person.id} value={person.id}>{person.name} · {person.cell}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {error && <p role="alert" className="text-2xs text-op-out-foreground">{error}</p>}
          <div><Button size="sm" variant="outline" onClick={add}>Add check</Button></div>
          <p className="text-3xs text-muted-foreground">A check becomes an open action. When it confirms the proposal, it counts as its owner’s confirmation.</p>
        </div>
      )}
    </section>
  );
}

function Activity({ review, conflict, people, onNote }: {
  review: Review; conflict: IncidentConflict; people: ReadonlyMap<string, Reviewer>; onNote: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const name = (id: string) => people.get(id)?.name ?? id;
  return (
    <section aria-labelledby="room-activity" className="mx-4 grid gap-2">
      <h3 id="room-activity" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">Activity</h3>
      <ol className="grid gap-2 border-l pl-3">
        <li className="text-2xs text-text-tertiary"><span className="t mr-2 text-muted-foreground">{conflict.reports.map(({ at }) => at).sort().at(-1)}</span>Raised: two sources report different values.</li>
        {review.history.map((event) => (
          <li key={event.id} className="grid gap-0.5 text-2xs">
            <span className="text-text-secondary"><span className="t mr-2 text-muted-foreground">{event.at}</span><span className="text-foreground">{name(event.by)}</span> {describe(event, conflict, name)}</span>
            {event.source && (
              <span className="flex items-start gap-1 pl-12 text-3xs text-muted-foreground">
                <MessageSquare aria-hidden="true" className="mt-0.5 size-3 shrink-0" /><span><span className="text-text-tertiary">{event.source.label}</span> · “{event.source.text}”</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="grid gap-1.5">
        <Textarea value={text} onChange={(e) => { setText(e.target.value); setError(undefined); }} rows={2} placeholder="Add a note for the others in this conflict" aria-label="Note" />
        {error && <p role="alert" className="text-2xs text-op-out-foreground">{error}</p>}
        <div><Button size="sm" variant="outline" onClick={() => { if (!text.trim()) return setError('Write a note first.'); onNote(text.trim()); setText(''); }}>Add note</Button></div>
      </div>
    </section>
  );
}

function describe(event: ReviewEvent, conflict: IncidentConflict, name: (id: string) => string): ReactNode {
  const value = (claim: number) => <span className="t text-foreground">{conflict.reports[claim]?.value}</span>;
  switch (event.kind) {
    case 'join': return 'joined';
    case 'leave': return 'left';
    case 'back': return <>backs {value(event.claim)}</>;
    case 'propose': return <>proposed {value(event.claim)}: {event.reason}</>;
    case 'confirm': return <>confirmed {value(event.claim)}</>;
    case 'disagree': return <>disagreed: {event.reason}</>;
    case 'check': return <>asked {name(event.owner)} to check: {event.title}</>;
    case 'check-done': return <>completed a check, which {event.outcome === 'confirms' ? 'confirms' : 'refutes'} the proposal{event.note ? `: ${event.note}` : ''}</>;
    case 'reopen': return <>reopened it: {event.reason}</>;
    case 'note': return <>noted: {event.text}</>;
  }
}

function ReasonForm({ label, placeholder, submit, onSubmit, onCancel }: {
  label: string; placeholder: string; submit: string; onSubmit: (reason: string) => void; onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  return (
    <div className="mt-1 grid gap-1.5">
      <Textarea value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} rows={2} aria-label={label} placeholder={placeholder} autoFocus />
      {error && <p role="alert" className="text-2xs text-op-out-foreground">{error}</p>}
      <div className="flex gap-1.5">
        <Button size="xs" onClick={() => (reason.trim() ? onSubmit(reason.trim()) : setError('Give a reason, so others can check it.'))}>{submit}</Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
