/*
  The crisis's common operating picture at one moment of the crisis clock: incidents by state, key figures,
  what needs attention and the facts known so far. The Dashboard and the wall view read the same picture,
  so both show the same numbers at the same time.
*/
import type { IncidentMapData } from '@/incident/incident-map';
import {
  conflictsAt, figureAt, isOpen, known, openActions, phaseAt, seconds, SEVERITY, solved, clockOf, type Crisis,
} from '@/incident/model';
import { conflictAt } from '@/incident/conflict-review';
import type { ReviewContextValue } from '@/incident/review-context';

export type ReportStatus = 'loading' | 'unavailable' | 'ready';

/** A key figure: a label, a value and a short note. `tone` is a text colour class; it marks only abnormal values. */
export type Kpi = { label: string; value: string; note: string; tone: string };

export function crisisPicture({ crisis, crisisMap, now, reportMinute, reportStatus, events, people }: {
  crisis: Crisis;
  crisisMap: IncidentMapData;
  now: number;
  reportMinute?: number;
  reportStatus: ReportStatus;
  events: ReviewContextValue['events'];
  people: ReviewContextValue['people'];
}) {
  const live = crisis.incidents.filter((incident) => phaseAt(incident.phases, now));
  const open = live.filter((incident) => !solved(incident, now))
    .sort((a, b) => SEVERITY[phaseAt(a.phases, now)!.state] - SEVERITY[phaseAt(b.phases, now)!.state] || a.number - b.number);
  const closed = live.filter((incident) => solved(incident, now));
  const upcoming = crisis.incidents.length - live.length;
  const assets = [...crisisMap.lines, ...crisisMap.stations];
  const involved = assets.filter(({ state }) => state !== 'endpoint').length;
  const out = assets.filter(({ state }) => state === 'out').length;
  const assetNote = reportMinute === undefined ? 'Awaiting reports'
    : reportMinute === Math.floor(now / 60) ? `${out} reported out` : `Reports at ${clockOf(reportMinute * 60)}`;
  const linkedConflicts = crisis.incidents.flatMap((incident) => conflictsAt(incident.conflicts, now).open.map((conflict) => {
    const state = conflictAt(conflict, events, people, now);
    return { conflict, incident, state, reopened: state.resolutions.length > 0 };
  }));
  const unlinkedConflicts = conflictsAt(crisis.conflicts, now).open.map((conflict) => ({
    conflict, incident: undefined, state: conflictAt(conflict, events, people, now), reopened: false,
  }));
  const conflicts = [...new Map([...linkedConflicts, ...unlinkedConflicts].map((item) => [item.conflict.id, item])).values()]
    .sort((a, b) => Number(b.reopened) - Number(a.reopened));
  const waiting = [...crisis.incidents.flatMap((incident) => openActions(incident.actions, now).filter(isOpen).map((action) => ({ action, incident }))),
    ...openActions(crisis.actions, now).filter(isOpen).map((action) => ({ action, incident: undefined }))]
    .sort((a, b) => seconds(a.action.at) - seconds(b.action.at));
  const facts = crisis.log.filter(({ at }) => known(at, now));
  /** The latest value a source gave for a crisis figure, or undefined before the first report. */
  const reported = (label: string) => {
    const found = crisis.figures.find((f) => f.label === label);
    return found && figureAt(found, now);
  };
  const figure = (label: string) => reported(label) ?? '—';
  const resa = reported('RESA customers without power');
  const imports = reported('Imports');

  const kpis: Kpi[] = [
    { label: 'Open incidents', value: String(open.length), note: `${closed.length} solved · ${upcoming} not started`, tone: open.length ? 'text-op-out-foreground' : 'text-foreground' },
    { label: 'Assets out', value: reportMinute === undefined ? '—' : String(out), note: assetNote, tone: out ? 'text-op-out-foreground' : 'text-foreground' },
    // Sources give one figure per DSO and never a total, so the value is Fluvius's and RESA's is in the note.
    { label: 'Customers without power', value: figure('Fluvius customers without power'), note: resa ? `Fluvius · RESA ${resa}` : 'Fluvius, Kempen', tone: 'text-foreground' },
    { label: 'Offshore lost', value: figure('Offshore lost'), note: reported('Offshore restart') ?? (imports ? `imports ${imports}` : 'not reported yet'), tone: 'text-foreground' },
    { label: 'Load shedding', value: figure('Load shedding'), note: reported('Load shedding') ? 'tranches 7 and 8' : 'no decision logged', tone: 'text-foreground' },
    { label: 'Open conflicts', value: reportStatus === 'ready' ? String(conflicts.length) : '—', note: 'two sources disagree', tone: conflicts.length ? 'text-iq-conflict' : 'text-foreground' },
    { label: 'Actions still open', value: String(waiting.length), note: 'no progress logged', tone: waiting.length ? 'text-op-degraded-foreground' : 'text-foreground' },
  ];

  return { open, closed, upcoming, involved, conflicts, waiting, facts, kpis, phase: phaseAt(crisis.phases, now) };
}
