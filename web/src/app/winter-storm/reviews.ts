/*
  Conflict reviews of the winter storm, read from the dataset: who questioned a figure, who checked it and who confirmed it.
  Every seeded event points at the message it comes from (`src`). Where the dataset has no explicit confirmation, the event is the
  message that shows the person agreeing, and its note says so.
*/
import type { EventSource, Reviewer, ReviewEvent, ReviewEventBody } from '@/incident/conflict-review';
import { MESSAGES, ROSTER } from './sources';

export const personId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export const REVIEWERS: Reviewer[] = ROSTER.filter(({ name }) => !/ SOC$/.test(name)).map((p) => ({
  id: personId(p.name), name: p.name, role: p.role, cell: p.team, organisation: p.organisation,
}));
export const PEOPLE = new Map(REVIEWERS.map((person) => [person.id, person]));

/** The dataset message sent at `time` by `sender`, as the source of an event. */
function src(time: string, sender: string, contains?: string): EventSource | undefined {
  const message = MESSAGES.find((m) => m.time === time && m.sender === sender && (!contains || m.text.includes(contains)));
  return message && { label: `${message.channel} · ${time}`, text: message.text };
}

let seq = 0;
const on = (conflict: string) => (at: string, name: string, event: ReviewEventBody, source?: EventSource): ReviewEvent =>
  ({ ...event, id: `seed-${++seq}`, conflict, at, by: personId(name), source } as ReviewEvent);

const location = on('nevele-location');
const earthing = on('nevele-earthing');
const lane = on('nevele-lane');
const arlon = on('arlon-press');
const laroche = on('laroche-trip');
const kempen = on('kempen-customers');
const offshore = on('offshore-loss');
const tranche = on('peak-tranche');

export const SEED_EVENTS: ReviewEvent[] = [
  // 380.141: where the conductor came down. Claim 0 = 7.9 km (fault locator), claim 1 = 1.8 km (patroller).
  location('16:09', 'Stijn Goossens', { kind: 'propose', claim: 1, reason: 'The patroller sees the conductor on the ground at the E40 crossing.' }, src('16:09', 'Stijn Goossens')),
  location('16:10', 'Dries Martens', { kind: 'confirm', claim: 1 }, src('16:10', 'Dries Martens')),
  location('16:38', 'Jolien Van Acker', { kind: 'back', claim: 0 }, src('16:38', 'Jolien Van Acker')),
  location('16:50', 'Eline Moerman', { kind: 'confirm', claim: 1 }, src('16:50', 'Eline Moerman')),

  // 380.141: earthed or not. Claim 0 = not earthed (16:10), claim 1 = earthed at both ends (16:57).
  earthing('16:58', 'Stijn Goossens', { kind: 'propose', claim: 1, reason: '380.141 is earthed at both ends since 16:57.' }, src('16:58', 'Stijn Goossens', '380.141')),
  earthing('17:01', 'Koenraad Verbist', { kind: 'confirm', claim: 1 }, src('17:01', 'Koenraad Verbist')),
  earthing('17:01', 'Koenraad Verbist', { kind: 'check', check: 'earthing-site', title: 'Patroller confirms the earthing on site and tells the fire officer', owner: personId('Stijn Goossens') }),
  earthing('17:18', 'Lt. Ilse Baert', { kind: 'note', text: 'The fire brigade still waits for Elia’s OK.' }, src('17:18', 'Lt. Ilse Baert')),
  earthing('17:41', 'Stijn Goossens', { kind: 'check-done', check: 'earthing-site', outcome: 'confirms', note: 'Fire officer called. The crew had waited an hour.' }, src('17:41', 'Stijn Goossens', 'Patrouilleur')),
  earthing('17:41', 'Tom Vervoort', { kind: 'confirm', claim: 1 }, src('17:41', 'Stijn Goossens', 'Patrouilleur')),

  // E40: when a lane reopens. Claim 0 = 19:30 (CCI), claim 1 = 21:00 (highway police).
  lane('19:36', 'Thomas Lemaire', { kind: 'check', check: 'lane-1930', title: 'Is the 19:30 estimate still valid? Ask CCI', owner: personId('Koenraad Verbist') }, src('19:36', 'Thomas Lemaire')),
  lane('19:39', 'Koenraad Verbist', { kind: 'propose', claim: 1, reason: 'Contractor still on the way, one person on site: 19:30 is not realistic. Say "later this evening".' }, src('19:39', 'Koenraad Verbist')),
  lane('19:39', 'Koenraad Verbist', { kind: 'check-done', check: 'lane-1930', outcome: 'confirms', note: '19:30 is not realistic.' }, src('19:39', 'Koenraad Verbist')),
  lane('19:44', 'Stijn Goossens', { kind: 'confirm', claim: 1 }, src('19:44', 'Stijn Goossens')),
  lane('20:40', 'Insp. Jan Wouters', { kind: 'confirm', claim: 1 }, src('20:40', 'Insp. Jan Wouters')),

  // Arlon–Bastogne in the 19:00 press draft. Claim 0 = both out (draft), claim 1 = 220.142 back (CC-Sud).
  arlon('19:16', 'Jolien Van Acker', { kind: 'check', check: 'arlon-draft', title: 'Check with CC-Sud: is Arlon–Bastogne still out?', owner: personId('Camille Renard') }, src('19:16', 'Jolien Van Acker')),
  arlon('19:22', 'Nathalie Pirard', { kind: 'note', text: 'ORES heard the old status and keeps its crews on alert.' }, src('19:22', 'Nathalie Pirard')),
  arlon('19:25', 'Julien Lambotte', { kind: 'propose', claim: 1, reason: '220.142 in service since 18:48; 220.143 stays out.' }, src('19:25', 'Camille Renard')),
  arlon('19:27', 'Camille Renard', { kind: 'check-done', check: 'arlon-draft', outcome: 'confirms', note: 'The communiqué is corrected.' }, src('19:27', 'Camille Renard')),
  arlon('19:27', 'Koenraad Verbist', { kind: 'confirm', claim: 1 }, { label: 'From the CCI status mail of 18:55', text: src('18:57', 'Koenraad Verbist')?.text ?? '' }),

  // 220.135: trip time. Claim 0 = 15:42, claim 1 = 16:42. Not settled in the dataset.
  laroche('16:49', 'Thomas Lemaire', { kind: 'check', check: 'laroche-time', title: 'Which trip time is right, 15:42 or 16:42? Check the protection records', owner: personId('Julien Lambotte') }, src('16:49', 'Thomas Lemaire')),

  // Kempen: customers without power. Claim 0 = 38,000 (Fluvius in writing), claim 1 = 83,000 (phone note).
  kempen('16:53', 'Bram Hendrickx', { kind: 'back', claim: 1 }, src('16:53', 'Bram Hendrickx')),
  kempen('16:56', 'Laure Dethier', { kind: 'check', check: 'kempen-writing', title: 'Get the Kempen customer count from Fluvius in writing', owner: personId('Dries Martens') }, src('16:56', 'Laure Dethier')),
  kempen('17:21', 'Bram Hendrickx', { kind: 'note', text: 'De Dagelijkse Stroom publishes 83,000 "according to Elia".' }, src('17:21', 'Bram Hendrickx')),
  kempen('17:23', 'Laure Dethier', { kind: 'propose', claim: 0, reason: 'Fluvius wrote 38,000 in the DSO WhatsApp at 16:43.' }, src('17:23', 'Laure Dethier')),
  kempen('17:23', 'Laure Dethier', { kind: 'check', check: 'kempen-article', title: 'Ask De Dagelijkse Stroom to correct its article to 38,000', owner: personId('Bram Hendrickx') }, src('17:23', 'Laure Dethier')),
  kempen('18:33', 'Dries Martens', { kind: 'check-done', check: 'kempen-writing', outcome: 'confirms', note: 'The peak was 38,000, never 83,000.' }, src('18:33', 'Kris Jacobs')),
  kempen('18:33', 'Kris Jacobs', { kind: 'confirm', claim: 0 }, src('18:33', 'Kris Jacobs')),
  kempen('19:05', 'Bram Hendrickx', { kind: 'check-done', check: 'kempen-article', outcome: 'confirms', note: 'The article now says 38,000.' }, src('19:05', 'Journalist De Dagelijkse Stroom')),

  // Offshore loss. Claim 0 = 2.8 GW (installed), claim 1 = 1.9 GW (what was produced). Settled, reopened when 2.8 came back, settled again.
  offshore('15:05', 'Sofie De Wulf', { kind: 'propose', claim: 1, reason: '2.8 GW is the installed capacity. The operator confirmed 1.9 GW was produced and lost.' }, src('15:05', 'Sofie De Wulf')),
  offshore('15:06', 'Thomas Lemaire', { kind: 'confirm', claim: 1 }, src('15:06', 'Thomas Lemaire')),
  offshore('15:09', 'Jolien Van Acker', { kind: 'confirm', claim: 1 }, src('15:09', 'Jolien Van Acker')),
  offshore('17:58', 'Pieter-Jan Dewitte', { kind: 'reopen', reason: 'FOD still uses 2.8 GW: it came in our 17:00 update v2.' }, src('17:58', 'Pieter-Jan Dewitte')),
  offshore('17:58', 'Pieter-Jan Dewitte', { kind: 'propose', claim: 1, reason: '1.9 GW everywhere, including the partners who got 2.8.' }, src('17:58', 'Pieter-Jan Dewitte')),
  offshore('20:00', 'Sofie De Wulf', { kind: 'confirm', claim: 1 }, src('20:00', 'Sofie De Wulf')),
  offshore('20:12', 'Laure Dethier', { kind: 'check', check: 'offshore-fod', title: 'Send the 1.9 GW correction to FOD and every partner who got 2.8', owner: personId('Jolien Van Acker') }, src('20:12', 'Laure Dethier')),
  offshore('20:14', 'Jolien Van Acker', { kind: 'check-done', check: 'offshore-fod', outcome: 'confirms', note: 'Correction sent.' }, src('20:14', 'Jolien Van Acker')),

  // Load-shedding tranche 7. Claim 0 = activated (NCCN 18:00), claim 1 = prepared, not activated.
  tranche('18:22', 'Laure Dethier', { kind: 'propose', claim: 1, reason: 'Decision CM/CCP 17:21: tranches 7 and 8 are prepared, not activated.' }, src('18:22', 'Laure Dethier')),
  tranche('18:22', 'Laure Dethier', { kind: 'check', check: 'tranche-nccn', title: 'Call NCCN for a written correction of its 18:00 update', owner: personId('Laure Dethier') }, src('18:22', 'Laure Dethier')),
  tranche('18:24', 'Pieter-Jan Dewitte', { kind: 'note', text: 'At NCCN they think tranche 7 is active.' }, src('18:24', 'Pieter-Jan Dewitte')),
  tranche('18:27', 'Thomas Lemaire', { kind: 'confirm', claim: 1 }, src('18:27', 'Thomas Lemaire')),
  tranche('18:32', 'Laure Dethier', { kind: 'check-done', check: 'tranche-nccn', outcome: 'confirms', note: 'NCCN sent a correction.' }, src('18:32', 'NCCN duty officer')),
  tranche('18:32', 'NCCN duty officer', { kind: 'confirm', claim: 1 }, src('18:32', 'NCCN duty officer')),
];
