/*
  Conflict review: no single person settles a conflict. People join a conflict, back one of its claims, propose a resolution,
  raise checks and confirm. A proposal settles the conflict once enough people agree, at least one of them from another cell.
  Everything is an event with a crisis-clock time, so a review replays with the clock like every other fact.
*/
import { known, seconds, type Clock, type Crisis, type IncidentAction, type IncidentConflict } from './model';

/** Someone who can take part in a review. */
export type Reviewer = { id: string; name: string; role: string; cell: string; organisation: string };

/** Where a seeded event comes from in the dataset. */
export type EventSource = { label: string; text: string };

type Base = { id: string; conflict: string; at: Clock; by: string; source?: EventSource };
export type ReviewEvent = Base & (
  | { kind: 'join' }
  | { kind: 'leave' }
  | { kind: 'back'; claim: number }
  | { kind: 'propose'; claim: number; reason: string }
  | { kind: 'confirm'; claim: number }
  | { kind: 'disagree'; reason: string }
  | { kind: 'check'; check: string; title: string; owner: string }
  | { kind: 'check-done'; check: string; outcome: 'confirms' | 'refutes'; note?: string }
  | { kind: 'reopen'; reason: string }
  | { kind: 'note'; text: string }
);
export type ReviewEventKind = ReviewEvent['kind'];
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** What an event says, without who, when and where. */
export type ReviewEventBody = DistributiveOmit<ReviewEvent, keyof Base>;
/** An event before the store gives it an id. */
export type ReviewEventDraft = DistributiveOmit<ReviewEvent, 'id'>;

export type Confirmation = { by: string; at: Clock; via?: string };
export type Proposal = { by: string; at: Clock; claim: number; reason: string; confirmations: Confirmation[] };
export type Check = { id: string; title: string; owner: string; by: string; at: Clock; done?: { at: Clock; outcome: 'confirms' | 'refutes'; note?: string } };
export type Stage = 'raised' | 'review' | 'proposed' | 'checking' | 'settled';

export type Review = {
  stage: Stage;
  /** People needed to agree, the proposer included. */
  quorum: number;
  participants: string[];
  /** Who backs each claim, by claim index. */
  backers: string[][];
  proposal?: Proposal;
  /** People who agree with the proposal: the proposer and everyone who confirmed it. */
  agreed: string[];
  /** The proposal still needs someone from a cell other than the proposer's. */
  needsOtherCell: boolean;
  checks: Check[];
  settled?: { at: Clock; claim: number; reason: string; by: string[] };
  /** Every event known at the time, oldest first. */
  history: ReviewEvent[];
};

export const quorumOf = (conflict: IncidentConflict) => (conflict.audience === 'external' ? 3 : 2);

export const STAGE_LABEL: Record<Stage, string> = {
  raised: 'Raised', review: 'Under review', proposed: 'Proposed', checking: 'Checking', settled: 'Settled',
};

const byTime = (a: ReviewEvent, b: ReviewEvent) => seconds(a.at) - seconds(b.at);

/** The review of one conflict as known at `now`. */
export function reviewAt(conflict: IncidentConflict, events: readonly ReviewEvent[], people: ReadonlyMap<string, Reviewer>, now: number): Review {
  const quorum = quorumOf(conflict);
  const history = events.filter((event) => event.conflict === conflict.id && known(event.at, now)).sort(byTime);
  const participants = new Set<string>();
  const backers = conflict.reports.map(() => new Set<string>());
  const checks = new Map<string, Check>();
  let proposal: Proposal | undefined;
  let settled: Review['settled'];
  const cell = (id: string) => people.get(id)?.cell ?? id;

  const back = (who: string, claim: number) => backers.forEach((set, index) => (index === claim ? set.add(who) : set.delete(who)));
  const agreeing = (p: Proposal) => [p.by, ...p.confirmations.map(({ by }) => by)];
  const confirm = (p: Proposal, who: string, at: Clock, via?: string) => {
    if (who === p.by || p.confirmations.some(({ by }) => by === who)) return;
    p.confirmations.push({ by: who, at, via });
    back(who, p.claim);
  };

  for (const event of history) {
    const who = event.by;
    if (event.kind !== 'leave') participants.add(who);
    switch (event.kind) {
      case 'leave': participants.delete(who); break;
      case 'back': back(who, event.claim); break;
      case 'propose':
        if (settled) break;
        proposal = { by: who, at: event.at, claim: event.claim, reason: event.reason, confirmations: [] };
        back(who, event.claim);
        break;
      case 'confirm':
        if (proposal && !settled && proposal.claim === event.claim) confirm(proposal, who, event.at);
        else back(who, event.claim);
        break;
      case 'disagree':
        if (proposal && !settled) {
          backers[proposal.claim].delete(who);
          proposal = undefined;
        }
        break;
      case 'check':
        checks.set(event.check, { id: event.check, title: event.title, owner: event.owner, by: who, at: event.at });
        participants.add(event.owner);
        break;
      case 'check-done': {
        const check = checks.get(event.check);
        if (!check || check.done) break;
        check.done = { at: event.at, outcome: event.outcome, note: event.note };
        if (proposal && !settled) {
          if (event.outcome === 'confirms') confirm(proposal, check.owner, event.at, check.title);
          else proposal = undefined;
        }
        break;
      }
      case 'reopen':
        settled = undefined;
        proposal = undefined;
        break;
      default: break;
    }
    if (proposal && !settled) {
      const agreed = agreeing(proposal);
      if (agreed.length >= quorum && agreed.some((id) => cell(id) !== cell(proposal!.by))) {
        settled = { at: event.at, claim: proposal.claim, reason: proposal.reason, by: agreed };
      }
    }
  }

  const all = [...checks.values()];
  const agreed = proposal ? agreeing(proposal) : [];
  const stage: Stage = settled ? 'settled'
    : all.some(({ done }) => !done) ? 'checking'
      : proposal ? 'proposed'
        : participants.size ? 'review' : 'raised';
  return {
    stage, quorum, participants: [...participants], backers: backers.map((set) => [...set]), proposal, agreed,
    needsOtherCell: Boolean(proposal && !agreed.some((id) => cell(id) !== cell(proposal!.by))),
    checks: all, settled, history,
  };
}

/** What is still missing before the proposal settles the conflict, in a few words. */
export function missing(review: Review) {
  if (review.settled) return undefined;
  if (!review.proposal) return 'No proposal yet';
  const left = Math.max(0, review.quorum - review.agreed.length);
  if (left) return `${left} more ${left === 1 ? 'person' : 'people'}${review.needsOtherCell ? ', one from another cell' : ''}`;
  return 'Someone from another cell';
}

/** Can this person confirm the current proposal? */
export const canConfirm = (review: Review, who: string) => Boolean(review.proposal && !review.settled && !review.agreed.includes(who));

/** The crisis as the reviews have it at `now`: settled conflicts carry their settlement, and every check is an action of its incident. */
export function applyReviews(crisis: Crisis, events: readonly ReviewEvent[], people: ReadonlyMap<string, Reviewer>, now: number): Crisis {
  const name = (id: string) => people.get(id)?.name ?? id;
  return {
    ...crisis,
    incidents: crisis.incidents.map((incident) => {
      const checks: IncidentAction[] = incident.conflicts.flatMap((conflict) =>
        reviewAt(conflict, events, people, END_OF_DAY).checks.map((check) => ({
          id: `check-${conflict.id}-${check.id}`, at: check.at, title: check.title,
          owner: `${name(check.owner)} · ${people.get(check.owner)?.cell ?? ''}`.replace(/ · $/, ''),
          status: 'open' as const, closedAt: check.done?.at, conflict: conflict.id,
          detail: `Check for the conflict “${conflict.subject}: ${conflict.property.toLowerCase()}”, raised by ${name(check.by)}.`,
        })));
      return {
        ...incident,
        actions: [...incident.actions, ...checks],
        conflicts: incident.conflicts.map((conflict) => {
          const { settled } = reviewAt(conflict, events, people, now);
          return { ...conflict, resolvedAt: settled?.at, resolution: settled && `${conflict.reports[settled.claim].value}. ${settled.reason}` };
        }),
      };
    }),
  };
}

const END_OF_DAY = 24 * 3600 - 1;

/** What the review waits for from this person, if anything: a check they own, or their confirmation as a participant. */
export function waitingOn(review: Review, who: string) {
  if (review.settled) return undefined;
  if (review.checks.some(({ owner, done }) => owner === who && !done)) return 'Your check';
  if (review.proposal && review.participants.includes(who) && !review.agreed.includes(who)) return 'Your confirmation';
  return undefined;
}
