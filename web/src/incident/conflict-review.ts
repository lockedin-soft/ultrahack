/*
  Resolving conflicts. A room lead picks one of the two versions, gives a reason and resolves the conflict. Only room leads
  may do this. A later report that contradicts the chosen version reopens the conflict by itself; a lead can also reopen it.
  Every resolution and reopening is kept with who did it and when, on the crisis clock, so it replays like every other fact.
*/
import { known, seconds, type Clock, type Crisis, type IncidentConflict, type LaterReport } from './model';

/** Someone in the crisis organisation. Only room leads resolve conflicts. */
export type Reviewer = { id: string; name: string; role: string; cell: string; organisation: string; lead: boolean };

/** Where a seeded event comes from in the dataset. */
export type EventSource = { label: string; text: string };

type Base = { id: string; conflict: string; at: Clock; by: string; source?: EventSource };
export type ResolutionEvent = Base & (
  | { kind: 'resolve'; version: 0 | 1; reason: string }
  | { kind: 'reopen'; reason: string }
);
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** An event before the store gives it an id. */
export type ResolutionDraft = DistributiveOmit<ResolutionEvent, 'id'>;
/** What an event says, without who, when and where. */
export type ResolutionBody = DistributiveOmit<ResolutionEvent, keyof Base>;

export type Resolution = { at: Clock; by: string; version: 0 | 1 | null; reason: string };

/** One line of a conflict's history. */
export type HistoryEntry =
  | { kind: 'raised'; at: Clock }
  | ({ kind: 'resolved'; source?: EventSource } & Resolution)
  | { kind: 'reopened'; at: Clock; by: string; reason: string; source?: EventSource }
  | { kind: 'report'; at: Clock; report: LaterReport; effect: 'reopened' | 'agrees' | 'while-open' };

export type ConflictState = {
  status: 'open' | 'resolved';
  resolution?: Resolution;
  /** The later report that reopened the conflict, while it stays open again. */
  reopenedBy?: LaterReport;
  /** Every resolution, in order: who resolved the conflict and when. */
  resolutions: Resolution[];
  history: HistoryEntry[];
  /** Later reports known at the time, per version. */
  later: LaterReport[][];
};

const raisedAt = (conflict: IncidentConflict) => conflict.openedAt ?? conflict.reports.map(({ at }) => at).sort().at(-1)!;

/** The conflict as known at `now`. Events by anyone who is not a room lead are ignored. */
export function conflictAt(conflict: IncidentConflict, events: readonly ResolutionEvent[], people: ReadonlyMap<string, Reviewer>, now: number): ConflictState {
  if (conflict.backend) {
    const history: HistoryEntry[] = [{ kind: 'raised', at: raisedAt(conflict) }];
    const resolution: Resolution | undefined = conflict.resolvedAt && known(conflict.resolvedAt, now)
      ? { at: conflict.resolvedAt, by: conflict.resolvedBy ?? 'Operator', version: null, reason: conflict.resolution ?? '' }
      : undefined;
    if (resolution) history.push({ kind: 'resolved', ...resolution });
    return { status: resolution ? 'resolved' : 'open', resolution, resolutions: resolution ? [resolution] : [], history, later: [[], []] };
  }
  type Step = { at: Clock; event?: ResolutionEvent; report?: LaterReport };
  const steps: Step[] = [
    ...events.filter((event) => event.conflict === conflict.id && known(event.at, now) && people.get(event.by)?.lead).map((event): Step => ({ at: event.at, event })),
    ...(conflict.later ?? []).filter(({ at }) => known(at, now)).map((report): Step => ({ at: report.at, report })),
  ].sort((a, b) => seconds(a.at) - seconds(b.at) || Number(Boolean(a.event)) - Number(Boolean(b.event)));

  const history: HistoryEntry[] = [{ kind: 'raised', at: raisedAt(conflict) }];
  const resolutions: Resolution[] = [];
  let resolution: Resolution | undefined;
  let reopenedBy: LaterReport | undefined;

  for (const { event, report } of steps) {
    if (report) {
      const effect = !resolution ? 'while-open' : report.version === resolution.version ? 'agrees' : 'reopened';
      history.push({ kind: 'report', at: report.at, report, effect });
      if (effect === 'reopened') { resolution = undefined; reopenedBy = report; }
    } else if (event?.kind === 'resolve') {
      resolution = { at: event.at, by: event.by, version: event.version, reason: event.reason };
      resolutions.push(resolution);
      reopenedBy = undefined;
      history.push({ kind: 'resolved', at: event.at, by: event.by, version: event.version, reason: event.reason, source: event.source });
    } else if (event?.kind === 'reopen' && resolution) {
      resolution = undefined;
      reopenedBy = undefined;
      history.push({ kind: 'reopened', at: event.at, by: event.by, reason: event.reason, source: event.source });
    }
  }

  return {
    status: resolution ? 'resolved' : 'open', resolution, reopenedBy, resolutions, history,
    later: [0, 1].map((version) => (conflict.later ?? []).filter((report) => report.version === version && known(report.at, now))),
  };
}

/** The crisis as the resolutions have it at `now`: each conflict carries its current resolution and who made it. */
export function applyResolutions(crisis: Crisis, events: readonly ResolutionEvent[], people: ReadonlyMap<string, Reviewer>, now: number): Crisis {
  return {
    ...crisis,
    incidents: crisis.incidents.map((incident) => ({
      ...incident,
      conflicts: incident.conflicts.map((conflict) => {
        if (conflict.backend) return conflict;
        const { resolution } = conflictAt(conflict, events, people, now);
        return {
          ...conflict,
          resolvedAt: resolution?.at,
          resolvedBy: resolution && people.get(resolution.by)?.name,
          resolution: resolution && `${resolution.version === null ? '' : `${conflict.reports[resolution.version].value}. `}${resolution.reason}`,
        };
      }),
    })),
  };
}
