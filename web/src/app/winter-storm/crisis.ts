/*
  PLACEHOLDER DATA: the synthetic winter storm crisis SYN-2027-S1 (19 Jan 2027), built from
  data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing through sources.generated.json.

  One incident per tab of the crisis logging workbook, plus the evening-peak adequacy stream. For each:
  - log: the tab's rows, in English (the original Dutch or French is kept), and every message that mentions the incident;
  - actions: the ACTIES rows that belong to it, with the time a later source shows them done;
  - conflicts: two sources that disagree on one fact. Who settles them, and when, comes from the reviews in reviews.ts;
  - phases and the site schematic: short English summaries of the logged state, each at the time it was logged.
  Statuses of actions, phase wording and schematic layout are an editorial reading of the logs. Nothing else is invented.
*/
import type { Clock, Crisis, ExternalMessage, Figure, Incident, IncidentAction, IncidentConflict, LogEntry, Person, Phase, SiteSchema, SourceKind } from '@/incident/model';
import { ACTIES, MESSAGES, RELEASES, ROSTER, TABS, type SourceMessage } from './sources';

/* ───────────── sources → log entries ───────────── */

/** Logged facts that a later source contradicts. Entries that match are flagged "Disputed" in the log. */
const DISPUTED = /7,9 km|7\.9 km|tripped,? (at )?16:42|16:42\?|83[.,]000|2[.,]8 GW|2,8 GW windproductie|activated load-shedding tranche 7|tranche 7 is activated|toujours attendus|Lovendegem|om 21u|21:00\. Your 19:30|around 19:30/i;

/** English for each row of a logging tab; null keeps a row that is already in English. */
const EN: Record<string, readonly (string | null)[]> = {
  '380-141 Nevele': [
    '380.141 Nevele–Waarschoot tripped on distance protection, reclosure failed. Send a patrol.',
    'Fault located 7.9 km from Nevele (towards Lovendegem/Waarschoot).',
    'Police report: cable on the E40 towards Bruges, at km 46, Nevele. Info to CCI.',
    'One vehicle hit and on fire, fire brigade on its way.',
    null,
    'Patroller on site: conductor on the ground at the E40 crossing, 1.8 km from Nevele (not 7.9 km).',
    'Fire brigade informed: line off, NOT earthed, keep 30 m away.',
    'Bundle conductor of one phase down, the other two phases still hang. Tower 23 looks OK.',
    null,
    'Earthing teams left for Nevele and Waarschoot.',
    '380.141 earthed at both ends. Fire brigade may extinguish.',
    'Long extinguishing of the vehicle (electric car).',
    'Decided to wait with the line contractor until the fire is out.',
    'Fire expected out around 18:00.',
    'Fire officer (OVD) confirmed by phone that the line is earthed.',
    'Fire out. Estimate how long clearing the conductor takes.',
    'Line contractor contacted: crew and aerial platform.',
    'Reopening the E40 depends on removing the conductor. Highway police asks for timing.',
    'Estimate (CCI): one lane free in about 40 min.',
    'Contractor still on the way, only one person on site.',
    'Conductor removed from the E40, temporarily hung up.',
    'Highway police: one E40 lane open again. Line repair tomorrow.',
    '380.141 stays earthed and out of service until the repair.',
  ],
  'SUD 220.142-143 Arlon': [
    '220.142 tripped, reclosure OK at 14:39 (conductor galloping?).',
    '220.142 AND 220.143 tripped, reclosure failed. Patrol requested.',
    'Arlon / South Luxembourg fed in N-0 via 220.149/150. Info to CCP.',
    null,
    'Creos informed of the risk (phone).',
    'Patrol on its way, N4 iced, ETA 16:30.',
    'Patrol on site: ice sleeves on the conductors, no visible break.',
    'Re-energising impossible while the Bastogne disconnectors are frozen. See the Bastogne tab.',
    'Creos called back: no change, still N-0.',
    'Thawing under way at Bastogne.',
    '220.143: broken spacers at towers 31–33, not restorable (at least 24 h).',
    'Trying to re-energise 220.142 in 10 minutes.',
    '220.142 back in service. 220.143 stays out.',
    'Creos and ORES informed: 220.142 in service, region back to partial N-1.',
  ],
  'SUD Bastogne 220 kV': [
    'Disconnectors frozen, remote switching impossible. Technician sent.',
    'Heat guns and a generator requested from CCI.',
    'Technician on site: whole substation iced, 3 cm of ice on the 220 kV disconnectors.',
    null,
    'Luxembourg fire brigade offers heat guns from the zone. Accepted.',
    'Namur truck stuck on the E411 (accident), new ETA 18:00.',
    'Two fire-brigade heat guns arrived and working.',
    'Namur truck arrived with 4 more heat guns.',
    'Disconnectors thawed, switching possible.',
    'Heat guns still expected.',
    'Technician stays on site tonight (refreezing risk).',
    'Bastogne-Sud 220 kV: no problem, normal service.',
  ],
  'SUD 220.135 La Roche': [
    '220.135 Bastogne–La Roche tripped at 15:42, reclosure failed.',
    'No customer impact (loop via Houffalize).',
    'Ardennes patrol on its way.',
    'Difficult access, 25 cm of snow, 4×4 vehicle requested.',
    'Tower 57 arm damaged (ice load). Not restorable, at least 1 day.',
    'Repair to be planned, a crane is needed.',
    'Line isolated and earthed.',
  ],
  'Kempen 150.157-158': [
    '150.157 Dessel-Zuid – Balen-Noord out, reclosure failed.',
    '150.158 out too (overload after 157, and ice). Balen-Noord de-energised.',
    'Fluvius: MV substations Mol, Balen and Dessel without power. Customer count follows.',
    'Polaris Chemicals Balen without supply, on its emergency generator. Priority customer (process).',
    'Fluvius: about 38,000 customers affected.',
    'Kempen patroller left.',
    'Tree on 150.157 between towers 12 and 13, conductor damaged. 157 cannot be reclosed.',
    '150.158: no visible damage, but iced. Reclose after a check?',
    'Fluvius takes over part of the load via MV loops (max 9 MW).',
    'Polaris: 6 h of diesel, no safety risk.',
    'Fluvius: about 21,000 customers still without power.',
    'CCP decision: try reclosing 150.158.',
    '150.158 back in service, Balen-Noord energised (N-0).',
    'Fluvius: all MV substations supplied again at 19:02.',
    '150.157 repair tomorrow 07:00. Tab marked green.',
  ],
  'SUD Herstal-Zoning GIS': [
    'Herstal-Zoning 150: busbar 1 tripped, smoke visible in the GIS building. Fire brigade called.',
    'RESA: partial loss of 4 MV feeders.',
    'Liège 2 fire brigade on site. Nobody enters before an SF6 check.',
    'RESA asked to take over load: RESA can take 50%.',
    'SF6 measurement OK, no leak. Access allowed with the fire brigade.',
    'Fault on the coupling VT; the smoke was VT insulation. Busbar 2 OK.',
    'Preparing to move the feeders to busbar 2.',
    'All feeders back on busbar 2, busbar 1 out of service.',
    'Fire brigade leaves the site.',
  ],
  'SUD 380.345 Huy-T-Ponts': [
    '380.345 tripped (icing), reclosure failed. 380.346 stays in service.',
    null,
    'Patrol impossible before tomorrow (night and snow).',
    'No re-energising while icing conditions last.',
  ],
  'EMS back-up': [null, null, 'Two switching agents needed in every critical substation (system defence plan).', null, null, null, null, null],
  'Bemanning posten': [
    'Requested: Huy 380 kV, 2 switching agents.', 'Requested: Temse 380 kV, 2 switching agents.', 'Requested: Courcelles 380 kV, 2 switching agents.',
    'Requested: Zwijndrecht-Noord 380 kV, 2 switching agents.', 'Requested: Zomergem 380 kV, 2 switching agents.', 'Requested: Zuienkerke-Oost 380 kV, 2 switching agents.',
    'Bastogne 220 kV: technician already on site.', 'Requested: Nandrin-Nord 220 kV, 2 switching agents.',
    'Manned: Huy, Temse and Zomergem 380 kV.', 'Manned: Courcelles and Zwijndrecht-Noord 380 kV.',
    'Manned: every substation except Zuienkerke-Oost (agent stuck in traffic).', 'Zuienkerke-Oost manned: 100%.',
  ],
};

/** The language a tab is written in: the regional cell North logs in Dutch, South in French. */
const TAB_LANG: Record<string, 'nl' | 'fr'> = { '380-141 Nevele': 'nl', 'Kempen 150.157-158': 'nl', 'EMS back-up': 'nl', 'Bemanning posten': 'nl' };

function tabLog(tab: string, filter: (text: string) => boolean = () => true): LogEntry[] {
  const rows = TABS[tab]?.rows ?? [];
  return rows.flatMap((row, index) => {
    const en = EN[tab]?.[index];
    const original = [row.text, row.action].filter(Boolean).join(' · ');
    if (!filter(original)) return [];
    return [{
      id: `${tab}-${row.row}`, at: row.time, kind: 'log' as const,
      title: en ?? original, original: en ? original : undefined, lang: en ? TAB_LANG[tab] ?? 'fr' : undefined,
      source: `${row.cell ?? ''} · logging · ${tab}`.replace(/^ · /, ''), disputed: DISPUTED.test(original), hidden: row.hidden || undefined,
    }];
  });
}

const KIND: Record<SourceMessage['kind'], SourceKind> = { chat: 'chat', call: 'call', email: 'email', transcript: 'transcript', note: 'note', social: 'social', press: 'press' };

function messages(match: RegExp): LogEntry[] {
  return MESSAGES.filter((m) => match.test(`${m.channel} ${m.text}`)).map((m, index) => ({
    id: `${m.file}-${m.time}-${index}`, at: m.time, kind: KIND[m.kind], title: m.text, lang: m.lang === 'en' ? undefined : m.lang,
    source: m.channel, sender: m.sender, disputed: DISPUTED.test(m.text),
  }));
}

const byTime = (entries: LogEntry[]) => entries.sort((a, b) => a.at.localeCompare(b.at));

/* ───────────── people: everyone who writes or is called about the incident ───────────── */

const FIELD = /Field|Fire & rescue|Police/;
function peopleIn(entries: readonly LogEntry[]): Person[] {
  const first = new Map<string, Clock>();
  for (const { sender, source, at } of entries) {
    for (const name of [sender, source.startsWith('Call to ') ? source.slice(8) : undefined]) {
      if (name && !first.has(name)) first.set(name, at);
    }
  }
  return ROSTER.filter(({ name }) => first.has(name)).map((p) => ({
    id: p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: p.name, role: p.role, team: p.team, organisation: p.organisation,
    onSite: FIELD.test(p.team) || /patroller|technician|switching agent/i.test(p.role), firstAt: first.get(p.name)!,
  }));
}

/* ───────────── actions: the ACTIES list, sorted to incidents ───────────── */

type ActionNote = { incident: string; title: string; due?: string; detail?: string };
/**
 * One note per ACTIES row, in the workbook's order: the incident it belongs to and an English title. A missing note leaves a row out
 * (a duplicate). Status and close time are not in the notes: they come from the row's own status column, see `fromWorkbook`.
 */
const ACTION_NOTES: (ActionNote | null)[] = [
  { incident: 'crisis', title: 'Activate crisis cells CCP, CCI, CCC and the regional cells' },
  { incident: 'crisis', title: 'Ask KMI for an hourly wind and ice update (coast and Ardennes)' },
  { incident: 'crisis', title: 'Postpone planned works, bring back elements in maintenance' },
  { incident: 'offshore', title: 'Request emergency import capacity from TenneT and RTE' },
  { incident: 'arlon', title: 'Patrol 220.142/143 Arlon–Bastogne', detail: 'N4 iced, patrol takes twice as long.' },
  { incident: 'bastogne', title: 'Heat guns and a generator to Bastogne 220 kV', detail: 'Four from the Namur warehouse; the fire brigade may lend more.' },
  { incident: 'nevele', title: 'Patrol 380.141, contact fire brigade and police at the E40' },
  { incident: 'arlon', title: 'Inform Creos about the N-0 situation in South Luxembourg' },
  { incident: 'ems', title: 'IT: give the go once the back-up EMS is usable by dispatchers', detail: 'Back-up switch-over running, ready in about 30 minutes.' },
  { incident: 'ems', title: 'Send switching agents to critical substations (emergency plan list)', detail: 'Two agents per substation, eight substations.' },
  { incident: 'kempen', title: 'Fluvius: can the MV grid take over the Balen load?' },
  { incident: 'crisis', title: 'Notify NCCN (federal coordination) and FOD Economie' },
  { incident: 'peak', title: 'Evening peak: assess the shortfall, decide on a call to reduce consumption' },
  { incident: 'herstal', title: 'Herstal-Zoning: fire brigade on site, wait for the all-clear before entering', detail: 'Nobody enters before the SF6 check.' },
  { incident: 'peak', title: 'Prepare load-shedding tranches 7 and 8 (do NOT activate)', detail: 'Prepared only, not activated.' },
  { incident: 'offshore', title: 'Correct the offshore figure everywhere: 1.9 GW, not 2.8', detail: 'Earlier messages and partner notes still carry 2.8 GW.' },
  { incident: 'peak', title: 'Call to reduce consumption 17:00–20:00 via NCCN and FOD' },
  { incident: 'nevele', title: 'Tell the E40 fire brigade that 380.141 is earthed', detail: 'Earthed at 16:57.' },
  { incident: 'kempen', title: 'Polaris Chemicals: confirm diesel autonomy (more than 4 h?)' },
  { incident: 'arlon', title: '220.143: plan the repair of the damaged spacers (at least 24 h)', due: 'at least 24 h', detail: 'Broken spacers at towers 31–33.' },
  { incident: 'crisis', title: 'Update DG Energie every 30 minutes' },
  { incident: 'kempen', title: 'Repair 150.157: book the line contractor for 07:00 tomorrow', due: 'tomorrow 07:00', detail: 'Tree between towers 12 and 13.' },
  { incident: 'arlon', title: 'Tell Creos and ORES that 220.142 is back' },
  { incident: 'nevele', title: 'E40: agree with highway police when a lane can reopen', detail: 'Highway police plans 21:00; CCI estimated 19:30.' },
  null,
  { incident: 'crisis', title: 'Night shift handover at 21:00: secretaries prepare the note', due: '21:00' },
  { incident: 'huy', title: '380.345: helicopter inspection at first light', due: 'first light' },
  { incident: 'peak', title: 'Release the load-shedding preparation (tranches 7 and 8)' },
  { incident: 'kempen', title: 'Correct the De Dagelijkse Stroom article: 38,000, not 83,000' },
  { incident: 'laroche', title: 'Defence 4×4 vehicles for Ardennes patrols tomorrow, via NCCN', detail: '25 cm of snow on the access to tower 57.' },
  { incident: 'nevele', title: 'Debriefing: one fixed fire-brigade contact for line incidents', due: 'debriefing' },
];
/**
 * The ACTIES status column, as the workbook has it at the end of the exercise: "open", "ongoing" or "en cours", "prepared",
 * "closed" or "closed HH:MM". A closed row without a time closes at the time it was logged.
 */
function fromWorkbook(status: string, at: Clock): Pick<IncidentAction, 'status' | 'closedAt' | 'logged'> {
  const closed = /^closed(?:\s+(\d\d:\d\d))?/i.exec(status);
  if (closed) return { status: 'open', closedAt: closed[1] ?? at, logged: status };
  if (/^(ongoing|en cours)$/i.test(status)) return { status: 'in-progress', logged: status };
  if (/^prepared$/i.test(status)) return { status: 'prepared', logged: status };
  return { status: 'open', logged: status };
}

const ACTIONS = ACTIES.flatMap((row, index) => {
  const note = ACTION_NOTES[index];
  if (!note) return [];
  return [{ ...note, ...fromWorkbook(row.status, row.time), id: `acties-${index}`, at: row.time, owner: row.who === 'CM' ? 'Main crisis room' : row.who }];
});
const actionsFor = (incident: string): IncidentAction[] => ACTIONS.filter((a) => a.incident === incident).map(({ incident: _, ...a }) => a);

/* ───────────── conflicts ───────────── */

const CONFLICTS: Record<string, IncidentConflict[]> = {
  nevele: [
    { id: 'nevele-location', subject: '380.141 fault', property: 'Where the conductor came down',
      reports: [{ value: '7.9 km from Nevele, towards Lovendegem', source: 'Distance protection (CCNO logging)', at: '15:52' },
        { value: '1.8 km from Nevele, at the E40 crossing', source: 'Patroller on site (CCNO logging)', at: '16:08' }],
      impact: 'The 16:41 tweet still placed the conductor "near Lovendegem".', suggestion: 'Use the patroller’s position.' },
    { id: 'nevele-earthing', subject: 'Fire brigade at the E40', property: 'Is 380.141 earthed?',
      reports: [{ value: 'NOT earthed, keep 30 m away', source: 'CCI to the fire officer (WhatsApp)', at: '16:10' },
        { value: 'Earthed at both ends', source: 'CCNO logging', at: '16:57' }],
      later: [
        { value: 'Earthed at both ends', version: 1, source: 'Crisis room briefing 17:01', at: '17:01' },
      ],
      impact: 'The fire brigade still works from the 16:10 message and keeps its distance.', suggestion: 'Call the fire officer (OVD) now.' },
    { id: 'nevele-lane', subject: 'E40 towards Bruges', property: 'When one lane can reopen',
      reports: [{ value: 'Around 19:30', source: 'CCI estimate (Teams · CCP CCI)', at: '19:13' },
        { value: '21:00', source: 'Highway police, from the contractor on site', at: '19:15' }],
      impact: 'Traffic information and the press quote different times.', suggestion: 'Say "later this evening" until the conductor is off.' },
  ],
  arlon: [
    { id: 'arlon-press', subject: 'Arlon–Bastogne', property: 'Status in the 19:00 press draft',
      reports: [{ value: 'Both circuits out', source: 'CCC press draft 19:00', at: '19:16' },
        { value: '220.142 in service since 18:48', source: 'CC-Sud logging', at: '18:48' }],
      later: [
        { value: '220.142 in service since 18:48', version: 1, source: 'CC-Sud to CCC (Teams · CCC 19:27)', at: '19:27' },
      ],
      impact: 'ORES heard the old status and kept its crews on alert.' },
  ],
  bastogne: [
    { id: 'bastogne-heatguns', subject: 'Heat guns at Bastogne', property: 'Have the heat guns arrived?',
      reports: [{ value: 'Six working (2 fire brigade, 4 from Namur)', source: 'CC-Sud logging 17:30 and 18:02', at: '18:02' },
        { value: 'Still expected', source: 'CC-Sud logging, hidden row', at: '18:29' }],
      impact: 'A hidden row in the workbook contradicts the rows above it.', suggestion: 'Trust the 18:02 row; the field confirmed the Namur truck.' },
  ],
  laroche: [
    { id: 'laroche-trip', subject: '220.135 Bastogne–La Roche', property: 'Trip time',
      reports: [{ value: '15:42', source: 'CC-Sud logging; briefing 15:31', at: '15:43' },
        { value: '16:42', source: 'CCI overhead lines expert (Teams · General)', at: '16:46' }],
      impact: 'Sets the order of the Ardennes trips.', suggestion: 'Keep 15:42: the logging and the 15:31 briefing agree.' },
  ],
  kempen: [
    { id: 'kempen-customers', subject: 'Kempen outage', property: 'Customers without power',
      reports: [{ value: '38,000', source: 'Fluvius in writing (WhatsApp · DSO liaison)', at: '16:43' },
        { value: '83,000', source: 'Spokesperson’s phone note; De Dagelijkse Stroom 17:20', at: '16:52' }],
      later: [
        { value: '38,000', version: 0, source: 'Fluvius call to CCNO: the peak was 38,000, never 83,000', at: '18:33' },
      ],
      impact: 'A news site publishes 83,000 "according to Elia".', suggestion: 'Use the written Fluvius figure, 38,000.' },
  ],
  offshore: [
    { id: 'offshore-loss', subject: 'Offshore wind', property: 'Generation lost in the storm',
      reports: [{ value: '2.8 GW', source: 'CCP 14:25 (installed capacity); EN statement to Belga 15:02', at: '14:25' },
        { value: '1.9 GW', source: 'CCP correction after the operator’s call', at: '15:05' }],
      later: [
        { value: '2.8 GW', version: 0, source: 'Elia update v2 to FOD and partners (e-mail 17:00)', at: '17:00' },
        { value: '2.8 GW', version: 0, source: 'FOD notes, via the NCCN liaison (Teams · NCCN liaison 17:58)', at: '17:58' },
        { value: '2.8 GW', version: 0, source: 'FOD Economie statement 18:15 (e-mail)', at: '18:15' },
        { value: '1.9 GW', version: 1, source: 'Adequacy summary of the evening peak (e-mail 20:00)', at: '20:00' },
      ],
      impact: 'Partners still quote 2.8 GW: Belga EN desk, update v2 and the FOD statement of 18:15.', suggestion: 'Send the correction to every partner who got 2.8.' },
  ],
  peak: [
    { id: 'peak-tranche', subject: 'Load-shedding plan', property: 'Is tranche 7 active?',
      reports: [{ value: 'Activated as a precaution', source: 'NCCN situation update 18:00', at: '18:05' },
        { value: 'Prepared, NOT activated', source: 'CM and CCP decision', at: '17:21' }],
      later: [
        { value: 'Prepared, NOT activated', version: 1, source: 'NCCN correction of its 18:00 update (e-mail 18:32)', at: '18:32' },
      ],
      impact: 'Federal partners believe load shedding is running.', suggestion: 'CCC calls NCCN for a written correction.' },
  ],
};

/* ───────────── incidents ───────────── */

const at = (time: Clock, state: Phase['state'], text: string): Phase => ({ at: time, state, text });
const fig = (label: string, ...points: [Clock, string][]): Figure => ({ label, points: points.map(([t, value]) => ({ at: t, value })) });
const s = (time: Clock, state: Phase['state'], status: string, detail?: string) => ({ at: time, state, status, detail });

/*
  Figures hold only values a source states, at the time the first source states them: no sums, differences or unit conversions.
  "all back" is the DSOs' own wording ("alle klanten terug gevoed", "tous les clients réalimentés").
*/
/** Fluvius, Kempen: DSO liaison WhatsApp 16:43, call to DG Energie 18:00, logging workbook 18:30, @Fluvius 19:04. */
const FLUVIUS_OUT = fig('Customers without power', ['16:26', 'counting'], ['16:43', '≈ 38,000'], ['18:00', '≈ 30,000'], ['18:30', '≈ 21,000'], ['19:04', 'all back']);
/** RESA, Herstal: DSO liaison WhatsApp 17:09 and 18:42. */
const RESA_OUT = fig('RESA customers without power', ['17:09', '≈ 6,500'], ['18:42', 'all back']);
/** Adequacy at the evening peak: Teams General 16:57, logging workbook 18:15, Teams General 18:36. */
const PEAK_MARGIN = fig('Margin at the peak', ['16:57', 'shortfall 500–700 MW'], ['18:15', 'restored'], ['18:36', '≈ 600 MW']);
/** Teams General 13:58 and 18:36, adequacy summary e-mail 20:00. */
const EVENING_LOAD = fig('Evening load', ['13:58', 'forecast 13.9 GW'], ['18:36', '13.4 GW at 18:30'], ['20:00', 'peak 13.6 GW at 18:15']);

type Def = Omit<Incident, 'log' | 'actions' | 'conflicts' | 'people'> & { match: RegExp; tabFilter?: (text: string) => boolean };

const DEFS: Def[] = [
  {
    id: 'nevele', tab: '380-141 Nevele', number: 1, region: 'North', kind: 'line',
    title: '380.141 conductor on the E40', location: 'Nevele, East Flanders · E40 km 46 towards Bruges',
    description: 'A phase of the 380 kV Nevele–Waarschoot line broke and fell across the E40. A car caught fire under it. The motorway was closed towards Bruges.',
    mapAssets: ['380.141'],
    match: /380\.141|Nevele|E40|Lovendegem|Brandweer E40|Wegpolitie|Ilse Baert|Jan Wouters/i,
    phases: [
      at('15:50', 'out', 'Tripped on distance protection; reclosure failed.'),
      at('15:58', 'out', 'Conductor on the E40, a car on fire under it. Motorway closed towards Bruges.'),
      at('16:57', 'out', 'Earthed at both ends. The fire brigade may extinguish.'),
      at('18:07', 'out', 'Fire out. Waiting for the line contractor.'),
      at('20:15', 'underControl', 'Conductor removed from the E40. Line earthed.'),
      at('20:40', 'underControl', 'One E40 lane open. Line repair tomorrow.'),
    ],
    figures: [fig('Fault location', ['15:52', '7.9 km'], ['16:08', '1.8 km from Nevele']), fig('E40 towards Bruges', ['16:06', 'closed'], ['20:40', '1 lane open'])],
    site: {
      title: '380.141 Nevele–Waarschoot', subtitle: 'Line from Nevele (left) to Waarschoot (right). The conductor fell where the line crosses the E40.',
      groups: [
        { id: 'nevele', label: 'Nevele 380 kV', nodes: [
          { id: 'bay-n', label: 'Line bay 380.141', code: 'BAY', states: [s('15:50', 'out', 'open'), s('16:57', 'underControl', 'open · earthed 16:57')] },
        ] },
        { id: 'line-a', label: 'Line 380.141', nodes: [
          { id: 'spans-a', label: 'Spans to tower 23', code: 'T1–23', states: [s('15:50', 'unknown', 'Not recorded'), s('16:14', 'normal', 'tower 23 looks OK')] },
        ] },
        { id: 'line-b', label: '1.8 km from Nevele', nodes: [
          { id: 'e40', label: 'E40 crossing', code: 'km 46', states: [s('15:58', 'out', 'conductor on the road'), s('16:14', 'out', 'phase L2 down, 2 phases hang'), s('20:15', 'underControl', 'conductor off the road')],
            exit: 'E40 towards Bruges' },
        ] },
        { id: 'line-c', label: 'Line 380.141', nodes: [
          { id: 'spans-b', label: 'Spans to Waarschoot', code: 'T24+', states: [s('15:50', 'unknown', 'Not recorded')] },
        ] },
        { id: 'waarschoot', label: 'Waarschoot 380 kV', nodes: [
          { id: 'bay-w', label: 'Line bay 380.141', code: 'BAY', states: [s('15:50', 'out', 'open'), s('16:57', 'underControl', 'open · earthed 16:57')] },
        ] },
      ],
      utilities: { id: 'scene', label: 'At the scene', nodes: [
        { id: 'fire', label: 'Car fire (electric)', code: 'FIRE', states: [s('15:58', 'out', 'burning'), s('18:07', 'normal', 'out at 18:07')] },
        { id: 'ovd', label: 'Fire officer (OVD)', code: 'OVD', states: [s('16:05', 'atRisk', 'waits: told "not earthed"'), s('17:41', 'normal', 'informed: earthed')] },
        { id: 'road', label: 'E40 traffic', code: 'ROAD', states: [s('16:06', 'out', 'closed from Nevele exit'), s('20:40', 'atRisk', 'one lane open')] },
        { id: 'contractor', label: 'Line contractor', code: 'CREW', states: [s('15:50', 'unknown', 'Not recorded'), s('18:17', 'atRisk', 'on the way'), s('19:23', 'atRisk', 'one person on site'), s('20:15', 'normal', 'conductor removed')] },
      ] },
      links: [['bay-n', 'spans-a'], ['spans-a', 'e40'], ['e40', 'spans-b'], ['spans-b', 'bay-w']],
    },
  },
  {
    id: 'arlon', tab: 'SUD 220.142-143 Arlon', number: 2, region: 'South', kind: 'line',
    title: 'Arlon–Bastogne: South Luxembourg on N-0', location: 'Arlon–Bastogne, Luxembourg province',
    description: 'Ice galloping tripped both 220 kV Arlon–Bastogne circuits. Arlon and South Luxembourg then hung on 220.149/150 alone: one more trip and the region goes dark.',
    mapAssets: ['220.142', '220.143', '220.149', '220.150'],
    match: /220\.14[23]|Arlon|Creos|N-0 Sud|Sud-Luxembourg|South Luxembourg|Luc Weber|Benoît Remacle/i,
    phases: [
      at('14:38', 'atRisk', '220.142 tripped and reclosed (galloping?).'),
      at('15:12', 'out', 'Both circuits out. South Luxembourg on N-0 via 220.149/150.'),
      at('16:33', 'out', 'Patrol: ice sleeves on the conductors, no break seen. Blocked by the frozen Bastogne disconnectors.'),
      at('18:10', 'out', '220.143 has broken spacers (at least 24 h). Only 220.142 can come back tonight.'),
      at('18:48', 'atRisk', '220.142 back. South Luxembourg on partial N-1; 220.143 out.'),
    ],
    figures: [fig('Supply to Arlon', ['15:12', 'N-0'], ['18:54', 'partial N-1']), fig('Creos support', ['15:48', 'max 80 MW'])],
    site: {
      title: 'Arlon–Bastogne 220 kV corridor', subtitle: 'Arlon (left) is fed from Bastogne over two circuits, with 220.149/150 as the only other way in.',
      groups: [
        { id: 'bastogne', label: 'Bastogne 220 kV', nodes: [
          { id: 'ds', label: 'Disconnectors', code: 'DS', states: [s('15:25', 'atRisk', 'frozen'), s('18:20', 'normal', 'thawed 18:20')] },
        ] },
        { id: 'circuits', label: 'Circuits', nodes: [
          { id: 'c142', label: '220.142', code: '142', states: [s('14:38', 'atRisk', 'tripped, reclosed'), s('15:12', 'out', 'out'), s('18:48', 'restored', 'back 18:48')] },
          { id: 'c143', label: '220.143', code: '143', states: [s('15:12', 'out', 'out'), s('18:10', 'underControl', 'spacers broken · ≥ 24 h')] },
        ] },
        { id: 'arlon', label: 'Arlon 220 kV', nodes: [
          { id: 'arlon-bb', label: 'Arlon busbar', code: 'BB', states: [s('14:38', 'normal', 'normal'), s('15:12', 'atRisk', 'N-0'), s('18:48', 'normal', 'partial N-1')], exit: 'South Luxembourg customers' },
        ] },
        { id: 'backup', label: 'Other infeed', nodes: [
          { id: 'c149', label: '220.149/150', code: '149', states: [s('14:38', 'normal', 'normal'), s('15:12', 'atRisk', 'only infeed'), s('18:48', 'normal', 'normal')], exit: 'Gorcy · Musson' },
          { id: 'creos', label: 'Creos interconnection', code: 'LU', states: [s('15:30', 'normal', 'can help, max 80 MW')] },
        ] },
      ],
      utilities: { id: 'field', label: 'Field and partners', nodes: [
        { id: 'patrol', label: 'Line patrol', code: 'PTL', states: [s('15:20', 'atRisk', 'on its way, N4 iced'), s('16:33', 'normal', 'on site')] },
        { id: 'ores', label: 'ORES informed', code: 'DSO', states: [s('15:12', 'unknown', 'Not recorded'), s('19:22', 'atRisk', 'has the old status'), s('19:41', 'normal', 'informed 19:41')] },
      ] },
      links: [['ds', 'c142'], ['ds', 'c143'], ['c142', 'arlon-bb'], ['c143', 'arlon-bb'], ['c149', 'arlon-bb']],
    },
  },
  {
    id: 'bastogne', tab: 'SUD Bastogne 220 kV', number: 3, region: 'South', kind: 'substation',
    title: 'Bastogne 220 kV frozen', location: 'Bastogne, Luxembourg province',
    description: 'The whole substation iced over. Its 220 kV disconnectors froze in 3 cm of ice, so nothing could be switched, including the Arlon circuits.',
    mapAssets: ['Bastogne 220 kV'],
    match: /Bastogne 220|Bastogne:|sectionneur|disconnector|heat.?gun|canons?\b|Namur|regel|refreez|Maxime Gillet|Marc Thiry/i,
    phases: [
      at('15:25', 'atRisk', 'Disconnectors frozen: no remote switching.'),
      at('16:02', 'atRisk', 'Whole substation iced, 3 cm on the 220 kV disconnectors. Heat guns on their way.'),
      at('17:30', 'atRisk', 'Two fire-brigade heat guns working.'),
      at('18:20', 'restored', 'Disconnectors thawed. Switching possible.'),
      at('18:45', 'atRisk', 'Technician stays overnight: refreezing risk around 03:00.'),
    ],
    figures: [fig('Heat guns', ['15:31', 'requested'], ['17:30', '2 working'], ['18:00', '2 working, Namur truck arrived']), fig('Ice on disconnectors', ['16:02', '3 cm'], ['18:20', 'thawed'])],
    site: {
      title: 'Bastogne 220 kV', subtitle: 'Circuits from Arlon (left) through the switchyard to La Roche (right).',
      groups: [
        { id: 'in', label: 'From Arlon', nodes: [
          { id: 'c142', label: '220.142', code: '142', states: [s('15:12', 'out', 'out'), s('18:48', 'restored', 'back 18:48')] },
          { id: 'c143', label: '220.143', code: '143', states: [s('15:12', 'out', 'out'), s('18:10', 'underControl', 'spacers broken')] },
        ] },
        { id: 'yard', label: 'Switchyard', nodes: [
          { id: 'ds142', label: 'Disconnectors 142 side', code: 'DS', states: [s('15:25', 'atRisk', 'frozen'), s('18:20', 'normal', 'thawed, tested')] },
          { id: 'ds-other', label: 'Other disconnectors', code: 'DS', states: [s('15:25', 'atRisk', 'frozen'), s('18:20', 'normal', 'thawed')] },
          { id: 'bb', label: '220 kV busbars', code: 'BB', states: [s('15:25', 'unknown', 'Not recorded')] },
        ] },
        { id: 'out', label: 'Towards La Roche', nodes: [
          { id: 'c135', label: '220.135', code: '135', states: [s('15:42', 'out', 'out'), s('18:10', 'underControl', 'tower 57 damaged'), s('20:10', 'underControl', 'earthed 20:10')], exit: 'La Roche-en-Ardenne' },
        ] },
        { id: 'sud', label: 'Neighbour', nodes: [
          { id: 'sud', label: 'Bastogne-Sud 220 kV', code: 'SUD', states: [s('16:27', 'normal', 'normal service')] },
        ] },
      ],
      utilities: { id: 'kit', label: 'On site', nodes: [
        { id: 'guns-fire', label: 'Fire-brigade heat guns', code: '×2', states: [s('16:40', 'atRisk', 'accepted, on their way'), s('17:30', 'normal', '2 working')] },
        { id: 'guns-namur', label: 'Namur heat guns', code: '×4', states: [s('16:18', 'atRisk', 'truck leaves 16:30'), s('17:05', 'out', 'stuck on the E411'), s('18:02', 'normal', 'arrived'), s('18:29', 'atRisk', '"still expected" (hidden row)')] },
        { id: 'gen', label: 'Generator', code: 'GEN', states: [s('15:31', 'atRisk', 'requested'), s('18:02', 'normal', 'on site')] },
        { id: 'tech', label: 'Technician', code: 'TECH', states: [s('15:25', 'atRisk', 'on the N4'), s('16:02', 'normal', 'on site'), s('18:45', 'normal', 'stays overnight')] },
      ] },
      links: [['c142', 'ds142'], ['c143', 'ds-other'], ['ds142', 'bb'], ['ds-other', 'bb'], ['bb', 'c135']],
    },
  },
  {
    id: 'laroche', tab: 'SUD 220.135 La Roche', number: 4, region: 'South', kind: 'line',
    title: '220.135 Bastogne–La Roche', location: 'Bastogne–La Roche-en-Ardenne, Luxembourg province',
    description: 'Ice overloaded tower 57 and bent its arm. No customers lost power: La Roche stayed fed through the loop via Houffalize. Snow kept patrols out.',
    mapAssets: ['220.135'],
    match: /220\.135|La Roche|Champlon|pylône 57|tower 57|4x4|4×4/i,
    phases: [
      at('15:42', 'out', 'Tripped, reclosure failed. No customer impact (loop via Houffalize).'),
      at('17:38', 'out', 'Access blocked by 25 cm of snow; 4×4 requested.'),
      at('18:10', 'underControl', 'Tower 57 arm damaged by ice. At least 1 day; a crane is needed.'),
      at('20:10', 'underControl', 'Line isolated and earthed.'),
    ],
    figures: [fig('Repair', ['18:10', 'at least 1 day']), fig('Access', ['17:38', '25 cm of snow'])],
    site: {
      title: '220.135 Bastogne–La Roche', subtitle: 'Line from Bastogne (left) to La Roche (right); the loop via Houffalize keeps La Roche fed.',
      groups: [
        { id: 'b', label: 'Bastogne 220 kV', nodes: [{ id: 'bay-b', label: 'Line bay 220.135', code: 'BAY', states: [s('15:42', 'out', 'open'), s('20:10', 'underControl', 'earthed 20:10')] }] },
        { id: 'line-a', label: 'Line 220.135', nodes: [
          { id: 't57', label: 'Tower 57', code: 'T57', states: [s('15:42', 'unknown', 'Not recorded'), s('18:10', 'out', 'arm bent by ice')] },
        ] },
        { id: 'line-b', label: 'Line 220.135', nodes: [
          { id: 'spans', label: 'Other spans', code: 'SPN', states: [s('15:42', 'unknown', 'Not recorded')] },
        ] },
        { id: 'r', label: 'La Roche-en-Ardenne 220 kV', nodes: [{ id: 'bay-r', label: 'Line bay 220.135', code: 'BAY', states: [s('15:42', 'out', 'open'), s('20:10', 'underControl', 'earthed 20:10')] }] },
        { id: 'loop', label: 'Supply to La Roche', nodes: [{ id: 'houffalize', label: 'Loop via Houffalize', code: 'LOOP', states: [s('15:55', 'normal', 'customers fed')], exit: 'La Roche customers' }] },
      ],
      utilities: { id: 'access', label: 'Access and repair', nodes: [
        { id: 'road', label: 'Road access', code: 'ROAD', states: [s('16:49', 'atRisk', 'closed at Champlon'), s('17:38', 'out', '25 cm of snow')] },
        { id: 'patrol', label: 'Ardennes patrol', code: 'PTL', states: [s('16:48', 'atRisk', 'on its way'), s('18:10', 'normal', 'damage found')] },
        { id: '4x4', label: 'Defence 4×4', code: '4×4', states: [s('17:38', 'atRisk', 'requested'), s('19:37', 'normal', 'confirmed for tomorrow')] },
        { id: 'crane', label: 'Crane', code: 'CRN', states: [s('18:40', 'atRisk', 'needed for the repair')] },
      ] },
      links: [['bay-b', 't57'], ['t57', 'spans'], ['spans', 'bay-r'], ['bay-r', 'houffalize']],
    },
  },
  {
    id: 'kempen', tab: 'Kempen 150.157-158', number: 5, region: 'North', kind: 'line', solvedAt: '19:10',
    title: 'Kempen: Balen-Noord dark', location: 'Dessel–Balen, Antwerp province (Kempen)',
    description: 'A tree fell on 150.157; its parallel circuit 150.158 tripped on overload and ice. Balen-Noord lost power, and with it Mol, Balen, Dessel and the Polaris Chemicals plant.',
    mapAssets: ['150.157', '150.158', 'Balen-Noord 150 kV'],
    match: /150\.15[78]|Kempen|Balen|Dessel|\bMol\b|Polaris|38[.,]000|83[.,]000|21[.,]000|Kris Jacobs|Fluvius/i,
    phases: [
      at('16:20', 'out', '150.157 out.'),
      at('16:24', 'out', '150.158 out too: Balen-Noord dark. Mol, Balen and Dessel without power.'),
      at('16:44', 'out', 'About 38,000 Fluvius customers without power.'),
      at('17:15', 'out', 'Tree on 150.157; 150.158 iced but undamaged.'),
      at('18:30', 'out', 'About 21,000 customers still without power.'),
      at('18:52', 'atRisk', '150.158 back; Balen-Noord energised on N-0.'),
      at('19:02', 'restored', 'All customers back. 150.157 repair tomorrow 07:00.'),
    ],
    figures: [
      FLUVIUS_OUT,
      fig('Polaris Chemicals', ['16:31', 'on diesel'], ['17:52', 'diesel 6 h'], ['18:55', 'back on the grid']),
    ],
    site: {
      title: 'Dessel-Zuid – Balen-Noord 150 kV', subtitle: 'Two parallel circuits feed Balen-Noord; Fluvius distributes to Mol, Balen and Dessel.',
      groups: [
        { id: 'dessel', label: 'Dessel-Zuid 150 kV', nodes: [{ id: 'dz', label: 'Dessel-Zuid busbar', code: 'BB', states: [s('16:20', 'normal', 'normal')] }] },
        { id: 'circuits', label: 'Circuits', nodes: [
          { id: 'c157', label: '150.157', code: '157', states: [s('16:20', 'out', 'out'), s('17:15', 'out', 'tree, towers 12–13'), s('19:10', 'underControl', 'repair 07:00')] },
          { id: 'c158', label: '150.158', code: '158', states: [s('16:24', 'out', 'out (overload, ice)'), s('17:22', 'out', 'iced, no damage'), s('18:52', 'restored', 'back 18:52')] },
        ] },
        { id: 'balen', label: 'Balen-Noord 150 kV', nodes: [{ id: 'bn', label: 'Balen-Noord busbar', code: 'BB', states: [s('16:24', 'out', 'de-energised'), s('18:52', 'atRisk', 'energised · N-0')] }] },
        { id: 'dso', label: 'Distribution (Fluvius)', nodes: [
          { id: 'mv', label: 'MV Mol, Balen, Dessel', code: 'MV', states: [s('16:26', 'out', 'no power'), s('17:48', 'atRisk', '9 MW via MV loops'), s('19:02', 'restored', 'all back 19:02')], exit: '≈ 38,000 customers' },
          { id: 'polaris', label: 'Polaris Chemicals', code: 'IND', states: [s('16:31', 'atRisk', 'on its emergency generator'), s('18:55', 'restored', 'back on the grid')] },
        ] },
      ],
      utilities: { id: 'checks', label: 'Checks', nodes: [
        { id: 'soc', label: 'SOC camera', code: 'SOC', states: [s('16:14', 'normal', 'no intrusion, tree visible')] },
        { id: 'patrol', label: 'Kempen patrol', code: 'PTL', states: [s('16:50', 'atRisk', 'on its way'), s('17:15', 'normal', 'tree found')] },
      ] },
      links: [['dz', 'c157'], ['dz', 'c158'], ['c157', 'bn'], ['c158', 'bn'], ['bn', 'mv'], ['bn', 'polaris']],
    },
  },
  {
    id: 'herstal', tab: 'SUD Herstal-Zoning GIS', number: 6, region: 'South', kind: 'substation',
    title: 'Herstal-Zoning GIS smoke', location: 'Herstal, Liège province',
    description: 'Busbar 1 of the 150 kV GIS tripped and smoke filled the building. Rumours of an explosion spread. The cause was a burnt coupling voltage transformer.',
    mapAssets: ['Herstal-Zoning 150 kV'],
    match: /Herstal|GIS|JDB|SF6|Milmort|RESA|couplage|coupling|Sarah Leloup|Gilles Halleux|Olivier Close/i,
    phases: [
      at('17:05', 'out', 'Busbar 1 tripped; smoke in the GIS building.'),
      at('17:08', 'out', 'RESA lost 4 MV feeders (about 6,500 customers).'),
      at('17:40', 'out', 'No SF6 leak; access with the fire brigade.'),
      at('17:50', 'atRisk', 'Coupling VT burnt; busbar 2 OK.'),
      at('18:40', 'underControl', 'All feeders on busbar 2; busbar 1 out of service.'),
    ],
    figures: [RESA_OUT],
    site: {
      title: 'Herstal-Zoning 150 kV GIS', subtitle: 'Two busbars and their coupling; RESA’s medium-voltage feeders leave on the right.',
      groups: [
        { id: 'gis', label: '150 kV GIS', nodes: [
          { id: 'bb1', label: 'Busbar 1', code: 'JDB1', states: [s('17:05', 'out', 'tripped'), s('18:40', 'underControl', 'out of service')] },
          { id: 'vt', label: 'Coupling VT', code: 'TP', states: [s('17:05', 'unknown', 'Not recorded'), s('17:50', 'out', 'burnt (smoke source)')] },
          { id: 'bb2', label: 'Busbar 2', code: 'JDB2', states: [s('17:05', 'normal', 'in service'), s('18:40', 'normal', 'carries all feeders')] },
        ] },
        { id: 'feeders', label: 'MV feeders (RESA)', nodes: [
          { id: 'f-lost', label: '4 feeders', code: 'MV', states: [s('17:08', 'out', 'lost'), s('17:26', 'atRisk', 'RESA takes 50%'), s('18:40', 'restored', 'on busbar 2')], exit: 'Milmort · ≈ 6,500 customers' },
          { id: 'f-other', label: 'Other feeders', code: 'MV', states: [s('17:08', 'normal', 'on busbar 2')] },
        ] },
      ],
      utilities: { id: 'safety', label: 'Safety', nodes: [
        { id: 'smoke', label: 'Smoke detector', code: 'SOC', states: [s('17:04', 'out', 'alarm in the GIS hall'), s('17:50', 'normal', 'cause found')] },
        { id: 'sf6', label: 'SF6 check', code: 'SF6', states: [s('17:12', 'atRisk', 'nobody enters'), s('17:40', 'normal', 'no leak')] },
        { id: 'fire', label: 'Fire brigade Liège 2', code: 'FIRE', states: [s('17:12', 'atRisk', 'on site'), s('18:44', 'normal', 'left')] },
      ] },
      links: [['bb1', 'vt'], ['vt', 'bb2'], ['bb1', 'f-lost'], ['bb2', 'f-other']],
    },
  },
  {
    id: 'huy', tab: 'SUD 380.345 Huy-T-Ponts', number: 7, region: 'South', kind: 'line',
    title: '380.345 Huy–Trois-Ponts', location: 'Huy–Trois-Ponts, Liège province',
    description: 'Icing tripped one of the two 380 kV circuits into the Ardennes. Its twin 380.346 carried the region alone; nobody could patrol before daylight.',
    mapAssets: ['380.345', '380.346'],
    match: /380\.34[56]|Huy|Trois-Ponts|hélico|helicopter/i,
    phases: [
      at('16:30', 'out', 'Tripped (icing); reclosure failed. 380.346 holds.'),
      at('16:36', 'atRisk', 'The Ardennes hang on one 380 kV circuit. Loading of 380.346 monitored.'),
      at('17:45', 'out', 'No patrol before tomorrow (night and snow).'),
      at('20:20', 'underControl', 'Helicopter inspection at first light.'),
    ],
    figures: [fig('Ardennes 380 kV', ['16:30', '380.346 still in service'])],
    site: {
      title: 'Huy–Trois-Ponts 380 kV', subtitle: 'Two circuits from Huy (left) to Trois-Ponts (right).',
      groups: [
        { id: 'huy', label: 'Huy 380 kV', nodes: [{ id: 'h', label: 'Huy busbar', code: 'BB', states: [s('16:30', 'normal', 'manned 17:15')] }] },
        { id: 'c', label: 'Circuits', nodes: [
          { id: 'c345', label: '380.345', code: '345', states: [s('16:30', 'out', 'out (icing)'), s('20:20', 'underControl', 'helicopter at first light')] },
          { id: 'c346', label: '380.346', code: '346', states: [s('16:30', 'atRisk', 'carries the Ardennes alone')] },
        ] },
        { id: 'tp', label: 'Trois-Ponts 380 kV', nodes: [{ id: 't', label: 'Trois-Ponts busbar', code: 'BB', states: [s('16:30', 'atRisk', 'single infeed')], exit: 'Ardennes' }] },
      ],
      utilities: { id: 'insp', label: 'Inspection', nodes: [
        { id: 'patrol', label: 'Road patrol', code: 'PTL', states: [s('17:45', 'out', 'impossible tonight'), s('20:22', 'normal', 'saw nothing, too dark')] },
        { id: 'heli', label: 'Helicopter', code: 'HELI', states: [s('20:20', 'atRisk', 'planned at first light')] },
      ] },
      links: [['h', 'c345'], ['h', 'c346'], ['c345', 't'], ['c346', 't']],
    },
  },
  {
    id: 'ems', tab: 'EMS back-up', number: 8, region: 'National', kind: 'system',
    title: 'Main EMS lost', location: 'National control centre',
    description: 'A cooling failure in data room A shut down the main energy management system. Dispatchers balanced by hand until the back-up EMS took over.',
    mapAssets: [],
    match: /\bEMS\b|AGC|aFRR|ICCP|data room|Ruben Cools|schakelagent|switching agent|bemand|Zuienkerke/i,
    phases: [
      at('16:05', 'out', 'Main EMS lost (cooling failure). Switching to back-up.'),
      at('16:07', 'out', 'AGC off: manual balancing, no aFRR.'),
      at('16:58', 'out', 'Back-up test: ICCP link to TenneT fails.'),
      at('17:40', 'atRisk', 'Back-up EMS in use by dispatchers.'),
      at('17:44', 'atRisk', 'AGC and aFRR running on the back-up.'),
      at('19:50', 'atRisk', 'Main EMS restore overnight, about 6 h from 22:00.'),
    ],
    figures: [fig('Balancing', ['16:07', 'manual, no aFRR'], ['17:44', 'AGC on back-up']), fig('Critical substations manned', ['16:31', '0 of 8'], ['17:15', '3 of 8'], ['17:28', '5 of 8'], ['17:36', '7 of 8'], ['18:05', '8 of 8'])],
    site: {
      title: 'Control system', subtitle: 'The main EMS in data room A, the back-up, and the functions that depend on them.',
      groups: [
        { id: 'room', label: 'Data room A', nodes: [
          { id: 'cooling', label: 'Cooling', code: 'HVAC', states: [s('16:05', 'out', 'failed'), s('19:50', 'atRisk', 'repair overnight')] },
          { id: 'main', label: 'Main EMS', code: 'EMS1', states: [s('16:05', 'out', 'shut down'), s('19:50', 'underControl', 'restore from 22:00')] },
        ] },
        { id: 'backup', label: 'Back-up', nodes: [
          { id: 'bu', label: 'Back-up EMS', code: 'EMS2', states: [s('16:05', 'atRisk', 'switch-over running'), s('17:40', 'normal', 'in use')] },
          { id: 'iccp', label: 'ICCP link TenneT', code: 'ICCP', states: [s('16:58', 'out', 'failing'), s('17:40', 'normal', 'working')], exit: 'TenneT' },
        ] },
        { id: 'func', label: 'Functions', nodes: [
          { id: 'agc', label: 'AGC and aFRR', code: 'AGC', states: [s('16:07', 'out', 'off: manual balancing'), s('17:44', 'normal', 'back on')] },
          { id: 'remote', label: 'Remote control', code: 'SCADA', states: [s('16:06', 'atRisk', 'delays expected'), s('17:40', 'normal', 'normal')] },
        ] },
      ],
      utilities: { id: 'defence', label: 'System defence plan', nodes: [
        { id: 'sa', label: 'Switching agents', code: '2 × 8', states: [s('16:31', 'atRisk', 'requested at 8 substations'), s('17:36', 'atRisk', '7 of 8 manned'), s('18:05', 'normal', 'all manned')] },
      ] },
      links: [['cooling', 'main'], ['main', 'bu'], ['bu', 'agc'], ['bu', 'remote'], ['bu', 'iccp']],
    },
  },
  {
    id: 'offshore', tab: 'Offshore storm cut-out', number: 9, region: 'National', kind: 'system',
    title: 'Offshore wind storm cut-out', location: 'Belgian North Sea',
    description: 'With gusts of 31 m/s the whole offshore fleet went into high-wind shutdown. The figure first sent out was the installed capacity, not what was lost.',
    mapAssets: [],
    match: /offshore|windpark|windmolens|wind farms|North Sea Wind|2[.,]8 GW|1[.,]9 GW|1\.900 MW|TenneT offers|RTE (peut|confirms)/i,
    phases: [
      at('14:05', 'atRisk', 'Farms entering high-wind shutdown, gusts 31 m/s.'),
      at('14:22', 'out', 'The whole fleet is shutting down. Imports requested.'),
      at('14:50', 'out', 'Injection stable at −1.9 GW against the forecast.'),
      at('19:20', 'atRisk', 'First farms restarting, +450 MW.'),
      at('20:30', 'atRisk', 'Offshore back to 1.1 GW. Full fleet not before 23:00.'),
    ],
    figures: [fig('Offshore production', ['13:58', '2.3 GW'], ['14:49', 'fully stopped'], ['19:21', '+450 MW restarting'], ['20:30', 'back to 1.1 GW']), fig('Extra imports offered', ['14:47', 'TenneT 900 MW · RTE 600 MW'], ['17:55', 'RTE 300 MW after 20:00'])],
    site: {
      title: 'Offshore and compensation', subtitle: 'The offshore fleet and what replaced it.',
      groups: [
        { id: 'sea', label: 'North Sea', nodes: [
          { id: 'fleet', label: 'Wind farms', code: '2.8 GW', states: [s('14:05', 'atRisk', 'shutting down'), s('14:48', 'out', 'all stopped'), s('19:20', 'atRisk', '450 MW back'), s('20:30', 'atRisk', '1.1 GW')] },
        ] },
        { id: 'comp', label: 'Compensation', nodes: [
          { id: 'tennet', label: 'TenneT import', code: 'NL', states: [s('14:47', 'atRisk', 'offered +900 MW'), s('17:16', 'normal', '+900 MW until 22:00')] },
          { id: 'rte', label: 'RTE import', code: 'FR', states: [s('14:55', 'atRisk', 'offered +600 MW'), s('17:55', 'atRisk', '600 MW, 300 after 20:00')] },
          { id: 'mfrr', label: 'mFRR reserves', code: 'mFRR', states: [s('14:15', 'normal', 'activated')] },
        ] },
        { id: 'sys', label: 'System', nodes: [{ id: 'bal', label: 'Belgian balance', code: 'BAL', states: [s('14:22', 'atRisk', 'importing'), s('18:15', 'normal', 'imports 3.1 GW')] }] },
      ],
      links: [['fleet', 'bal'], ['tennet', 'bal'], ['rte', 'bal'], ['mfrr', 'bal']],
    },
  },
  {
    id: 'peak', tab: 'CCP - System Overview', number: 10, region: 'National', kind: 'system',
    title: 'Evening peak adequacy', location: 'Belgium, national',
    description: 'A cold evening peak of 13.9 GW met the offshore loss and the outages. CCP prepared load-shedding tranches 7 and 8 and asked the public to save electricity.',
    mapAssets: [],
    match: /peak|piek|pointe|load.?shedding|tranche|schijf|schijven|afschakel|délestage|Powerindicator|consumption|verbruik|consommation|margin/i,
    tabFilter: (text) => !/offshore farms|operator:/i.test(text),
    phases: [
      at('13:58', 'normal', 'Evening peak forecast 13.9 GW (cold, −4 °C).'),
      at('16:57', 'atRisk', 'Shortfall of 500–700 MW expected around 18:15.'),
      at('17:21', 'atRisk', 'Tranches 7 and 8 PREPARED, not activated. Call to reduce consumption.'),
      at('18:15', 'atRisk', 'Imports 3.1 GW and demand response 350 MW: margin restored.'),
      at('19:46', 'restored', 'Peak passed without load shedding.'),
      at('20:30', 'restored', 'Tranches 7 and 8 released.'),
    ],
    figures: [PEAK_MARGIN, fig('Load shedding', ['17:21', 'prepared, not active'], ['20:30', 'released'])],
    site: {
      title: 'Adequacy at the evening peak', subtitle: 'Demand against supply, and the defence measures held in reserve.',
      groups: [
        { id: 'demand', label: 'Demand', nodes: [
          { id: 'load', label: 'Evening load', code: 'LOAD', states: [s('13:58', 'atRisk', 'forecast 13.9 GW'), s('18:36', 'normal', '13.4 GW at 18:30')] },
          { id: 'call', label: 'Public call', code: 'CALL', states: [s('17:21', 'atRisk', 'decided'), s('17:48', 'normal', 'published 17:00–20:00')] },
        ] },
        { id: 'supply', label: 'Supply', nodes: [
          { id: 'imp', label: 'Imports', code: 'IMP', states: [s('13:58', 'normal', '1.2 GW'), s('18:15', 'normal', '3.1 GW')] },
          { id: 'dr', label: 'Demand response', code: 'DR', states: [s('18:15', 'normal', '350 MW')] },
          { id: 'off', label: 'Offshore', code: 'OFF', states: [s('14:50', 'out', '−1.9 GW'), s('20:30', 'atRisk', '1.1 GW')] },
        ] },
        { id: 'defence', label: 'Defence plan', nodes: [
          { id: 't7', label: 'Tranche 7', code: 'T7', states: [s('17:21', 'atRisk', 'prepared, not active'), s('20:30', 'normal', 'released')] },
          { id: 't8', label: 'Tranche 8', code: 'T8', states: [s('17:21', 'atRisk', 'prepared, not active'), s('20:30', 'normal', 'released')] },
        ] },
      ],
      links: [['load', 'imp'], ['load', 'dr'], ['load', 'off'], ['imp', 't7'], ['dr', 't8']],
    },
  },
];

function build(def: Def): Incident {
  const { match, tabFilter, ...incident } = def;
  const log = byTime([...tabLog(def.tab, tabFilter), ...messages(match)]);
  return { ...incident, log, actions: actionsFor(def.id), conflicts: CONFLICTS[def.id] ?? [], people: peopleIn(log) };
}

const INCIDENTS = DEFS.map(build);

const CRISIS_LOG = byTime([
  ...Object.keys(TABS).flatMap((tab) => tabLog(tab)),
]);

/* ───────────── external communication: what the crisis team sent to the press ───────────── */

const EXTERNAL: ExternalMessage[] = [
  ...RELEASES.map((r) => ({
    id: r.file, at: r.time, kind: 'release' as const, status: r.status === 'draft' ? 'draft' as const : 'sent' as const,
    to: 'All media', by: 'CCC', title: r.title, text: r.text, lang: r.lang,
  })),
  // Statements e-mailed to a press agency.
  ...MESSAGES.filter((m) => m.kind === 'email' && /\(belga\)/i.test(m.to ?? '')).map((m) => ({
    id: m.file, at: m.time, kind: 'statement' as const, status: 'sent' as const,
    to: 'Belga', by: m.sender, title: m.channel.replace('E-mail · ', ''), text: m.text, lang: m.lang,
  })),
  // Journalists who called a spokesperson, with the answer they were given.
  ...MESSAGES.filter((m) => m.kind === 'call' && /journalist/i.test(m.role ?? '')).map((m) => ({
    id: m.file, at: m.time, kind: 'answer' as const, status: 'sent' as const,
    to: m.role!.split(', ').at(-1)!, by: (m.to ?? '').replace(/ \(.*/, ''), title: m.text, lang: m.lang,
  })),
].sort((a, b) => a.at.localeCompare(b.at));

export const WINTER_STORM: Crisis = {
  id: 'SYN-2027-S1',
  scenarioId: 'S1',
  title: 'Winter storm Aurel',
  location: 'Belgium · coast, Kempen, Liège and the Ardennes',
  description: 'Code orange for wind on the coast and freezing rain in the Ardennes. Offshore wind cut out, ice tripped lines in the south, a conductor fell on the E40, the main EMS failed, and a cold evening peak loomed.',
  date: '2027-01-19',
  timeZone: 'Europe/Brussels',
  start: '13:45',
  end: '21:00',
  initial: '17:45',
  level: 3,
  phases: [
    at('13:45', 'atRisk', 'Code orange: crisis cells activated.'),
    at('14:50', 'atRisk', 'Offshore fleet stopped: −1.9 GW, imports requested.'),
    at('15:12', 'out', 'South Luxembourg on N-0 after both Arlon–Bastogne circuits tripped.'),
    at('16:55', 'out', 'Federal scale: north, south and the EMS. NCCN notified.'),
    at('18:15', 'atRisk', 'Margin restored for the peak; Kempen and Herstal restoring.'),
    at('19:46', 'atRisk', 'Peak passed without load shedding. Five circuits stay out overnight.'),
    at('20:47', 'underControl', 'Handover to the night shift at 21:00.'),
  ],
  figures: [
    // Each DSO separately: the sources never give a total.
    { ...FLUVIUS_OUT, label: 'Fluvius customers without power' },
    RESA_OUT,
    // The loss as corrected by offshore control (14:49), then the restart as reported (Teams 19:21, logging workbook 20:30).
    fig('Offshore lost', ['14:05', 'shutting down'], ['14:49', '1.9 GW']),
    fig('Offshore restart', ['19:21', '+450 MW restarting'], ['20:30', 'back to 1.1 GW']),
    fig('Imports', ['13:58', '1.2 GW'], ['18:15', '3.1 GW']),
    fig('Load shedding', ['17:21', 'prepared'], ['20:30', 'released']),
    PEAK_MARGIN,
    EVENING_LOAD,
  ],
  incidents: INCIDENTS,
  actions: actionsFor('crisis'),
  conflicts: [],
  log: CRISIS_LOG,
  external: EXTERNAL,
};
