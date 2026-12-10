import type { IncidentSummary } from '../types';

export type IncidentFact = { at: string; title: string; source?: string };
export type IncidentAction = { title: string; owner: string; status: string };
export type IncidentTeam = { name: string; people: { name: string; role: string }[] };
export type IncidentConflict = { title: string; report: string; update: string };
export type SiteElement = { name: string; state: string };

export type IncidentDetailData = {
  description?: string;
  recordedAt?: string;
  facts: IncidentFact[];
  actions: IncidentAction[];
  teams: IncidentTeam[];
  conflicts: IncidentConflict[];
  site: SiteElement[];
};

const pepingenTime = (time: string) => `2027-02-11T${time}:00+01:00`;

// Exercise records from the S2 crisis-room transcripts, contact roster, and correction emails.
// The open items model the 13:00 handoff, including reconciliation of superseded figures.
const PEPINGEN: IncidentDetailData = {
  description: 'A Buchholz alarm on transformer TR2 preceded an oil fire. The 380 kV busbar protection isolated the station, and the fire brigade arrived at 07:54.',
  recordedAt: pepingenTime('13:00'),
  facts: [
    { at: pepingenTime('07:38'), title: 'TR2 Buchholz alarm received', source: '08:00 crisis room' },
    { at: pepingenTime('07:41'), title: 'Oil fire reported on transformer TR2', source: '08:00 crisis room' },
    { at: pepingenTime('07:42'), title: '380 kV busbar protection opened the station connections', source: '08:00 crisis room' },
    { at: pepingenTime('07:54'), title: 'Fire brigade arrived on site', source: '08:00 crisis room' },
    { at: pepingenTime('09:20'), title: 'Fire reported under control', source: '10:20 Elia update' },
    { at: pepingenTime('10:20'), title: 'Elia revised the affected customer count to 525,000', source: '10:20 Elia update' },
    { at: pepingenTime('10:52'), title: 'NCCN confirmed one fire and the revised customer count', source: '10:52 NCCN correction' },
    { at: pepingenTime('12:45'), title: 'Busbar 2 repair estimated at three weeks minimum', source: '12:45 crisis room' },
  ],
  actions: [
    { title: 'Complete site damage report', owner: 'CCI', status: 'Awaiting assessment' },
    { title: 'Assess extinguishing water in the retention basin', owner: 'CCI', status: 'Follow-up' },
    { title: 'Schedule busbar 2 repairs', owner: 'CCI', status: 'Awaiting schedule' },
  ],
  teams: [
    { name: 'CCI', people: [
      { name: 'Bart Vanderlinden', role: 'Infrastructure lead' },
      { name: 'Isabelle Moreau', role: 'Substations expert' },
      { name: 'Lotte Smolders', role: 'Crisis cell secretary' },
    ] },
    { name: 'CCNO', people: [
      { name: 'Jeroen Pauwels', role: 'Regional crisis cell lead North' },
      { name: 'Kim Vermeiren', role: 'Regional dispatcher North' },
    ] },
  ],
  conflicts: [{
    title: 'Affected customer count',
    report: '650,000 customers · Earlier Elia estimate based on MW',
    update: '525,000 customers · DSO figures in the 10:20 Elia update and 10:52 NCCN correction',
  }],
  site: [
    { name: '380 kV switchyard', state: 'Isolated by protection' },
    { name: 'Busbar 2', state: 'Damaged · repair pending' },
    { name: 'Transformer TR2', state: 'Fire-damaged' },
  ],
};

const neveleTime = (time: string) => `2027-01-19T${time}:00+01:00`;

// S1 road closure, earthing confirmation, and repair handoff from the exercise log.
const NEVELE: IncidentDetailData = {
  description: 'The E40 towards Brugge closed at Nevele. Fire crews waited for confirmation that circuit 380.141 was earthed before approaching the conductor.',
  recordedAt: neveleTime('20:55'),
  facts: [
    { at: neveleTime('15:50'), title: 'Conductor down across the E40', source: 'Exercise incident record' },
    { at: neveleTime('16:06'), title: 'Police confirmed the E40 closure towards Brugge', source: 'Elia / fire brigade chat' },
    { at: neveleTime('16:57'), title: 'Circuit earthed at both ends', source: '17:41 CCNO call to fire brigade' },
    { at: neveleTime('20:40'), title: 'One lane reopened', source: '20:45 crisis room' },
  ],
  actions: [
    { title: 'Repair circuit 380.141', owner: 'CCI', status: 'Contractor scheduled tomorrow' },
    { title: 'Confirm full reopening of the E40', owner: 'CCNO', status: 'Expected around 07:00' },
  ],
  teams: [
    { name: 'CCNO', people: [{ name: 'Stijn Goossens', role: 'Regional crisis cell lead North' }] },
    { name: 'CCI', people: [{ name: 'Koenraad Verbist', role: 'Infrastructure lead' }] },
    { name: 'CCP', people: [] },
  ],
  conflicts: [{
    title: 'Reported fault location along circuit 380.141',
    report: '7.9 km from Nevele · Initial report',
    update: '1.8 km from Nevele · On-site correction',
  }],
  site: [
    { name: 'Nevele 380 kV terminal', state: 'Earthed' },
    { name: 'Circuit 380.141 · E40 crossing', state: 'Conductor down' },
    { name: 'Waarschoot 380 kV terminal', state: 'Earthed' },
  ],
};

const SCENARIO_SNAPSHOTS: Partial<Record<string, string>> = {
  'SYN-2027-S1': neveleTime('20:55'),
  'SYN-2027-S2': pepingenTime('13:00'),
  'SYN-2027-S3': '2027-02-25T16:00:00+01:00',
};

export function getMockIncidentDetail(incident: IncidentSummary): IncidentDetailData {
  if (incident.id === 'SYN-2027-S2:pepingen-tr2-fire') return PEPINGEN;
  if (incident.id === 'SYN-2027-S1:380-141-nevele') return NEVELE;

  const facts: IncidentFact[] = [{ at: incident.startedAt, title: 'Incident started', source: 'Exercise incident record' }];
  if (incident.resolvedAt) {
    facts.push({ at: incident.resolvedAt, title: 'Incident resolved', source: 'Exercise incident record' });
  }
  return {
    recordedAt: incident.isMock ? SCENARIO_SNAPSHOTS[incident.scenarioId] : undefined,
    facts,
    actions: [],
    teams: incident.cells.map((name) => ({ name, people: [] })),
    conflicts: [],
    site: [],
  };
}
