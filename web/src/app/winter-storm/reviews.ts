/*
  Conflict resolutions of the winter storm, read from the dataset: which room lead settled each conflict, on which version, when.
  Every seeded event points at the message it comes from (`src`). Reopening is not seeded: later reports in crisis.ts reopen a
  conflict when they contradict its resolution.
*/
import type { EventSource, ResolutionBody, ResolutionEvent, Reviewer } from '@/incident/conflict-review';
import { MESSAGES, ROSTER } from './sources';

export const personId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Room leads: the crisis manager and the lead of each Elia crisis cell. Only they resolve conflicts. */
const LEAD = /\blead\b|crisis manager/i;

export const REVIEWERS: Reviewer[] = ROSTER.filter(({ name }) => !/ SOC$/.test(name)).map((p) => ({
  id: personId(p.name), name: p.name, role: p.role, cell: p.team, organisation: p.organisation,
  lead: p.organisation === 'Elia' && LEAD.test(p.role),
}));
export const PEOPLE = new Map(REVIEWERS.map((person) => [person.id, person]));
export const LEADS = REVIEWERS.filter(({ lead }) => lead);

/** The dataset message sent at `time` by `sender`, as the source of an event. */
function src(time: string, sender: string, contains?: string): EventSource | undefined {
  const message = MESSAGES.find((m) => m.time === time && m.sender === sender && (!contains || m.text.includes(contains)));
  return message && { label: `${message.channel} · ${time}`, text: message.text };
}

let seq = 0;
const on = (conflict: string, at: string, name: string, event: ResolutionBody, source?: EventSource): ResolutionEvent =>
  ({ ...event, id: `seed-${++seq}`, conflict, at, by: personId(name), source } as ResolutionEvent);

export const SEED_EVENTS: ResolutionEvent[] = [
  on('nevele-location', '16:09', 'Stijn Goossens', { kind: 'resolve', version: 1, reason: 'The patroller sees the conductor on the ground at the E40 crossing; the fault locator was wrong.' }, src('16:09', 'Stijn Goossens')),
  on('nevele-earthing', '16:58', 'Stijn Goossens', { kind: 'resolve', version: 1, reason: '380.141 is earthed at both ends since 16:57. The fire brigade may extinguish.' }, src('16:58', 'Stijn Goossens', '380.141')),
  on('nevele-lane', '19:39', 'Koenraad Verbist', { kind: 'resolve', version: 1, reason: 'Contractor still on the way, one person on site: 19:30 is not realistic. Say "later this evening".' }, src('19:39', 'Koenraad Verbist')),
  on('arlon-press', '19:25', 'Julien Lambotte', { kind: 'resolve', version: 1, reason: '220.142 in service since 18:48; 220.143 stays out. Correct the 19:00 draft.' }, src('19:25', 'Camille Renard')),
  on('kempen-customers', '17:23', 'Laure Dethier', { kind: 'resolve', version: 0, reason: 'Fluvius wrote 38,000 in the DSO WhatsApp at 16:43. The 83,000 came from a bad phone line.' }, src('17:23', 'Laure Dethier')),
  // Offshore: resolved on 1.9 GW, reopened twice when 2.8 GW came back (update v2 at 17:00, FOD notes at 17:58).
  on('offshore-loss', '15:06', 'Thomas Lemaire', { kind: 'resolve', version: 1, reason: '2.8 GW is the installed capacity. The operator confirmed 1.9 GW was produced and lost.' }, src('15:06', 'Thomas Lemaire')),
  on('offshore-loss', '17:26', 'Laure Dethier', { kind: 'resolve', version: 1, reason: 'The offshore figure is 1.9 GW everywhere.' }, src('17:26', 'Laure Dethier')),
  on('offshore-loss', '20:14', 'Laure Dethier', { kind: 'resolve', version: 1, reason: 'Correction sent to FOD and every partner who got 2.8 GW.' }, src('20:14', 'Jolien Van Acker')),
  on('peak-tranche', '18:27', 'Thomas Lemaire', { kind: 'resolve', version: 1, reason: 'Decision CM/CCP 17:21: tranches 7 and 8 are prepared, not activated. CCC asks NCCN for a correction.' }, src('18:27', 'Thomas Lemaire')),
];
