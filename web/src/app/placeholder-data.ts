/*
 * PLACEHOLDER DATA — not real content.
 * The app has no backend yet. These values demonstrate the app bar and the synthetic incident workspace.
 * Replace them with real data when it exists. Keep components free of this file: they take everything through props.
 */
import type { IncidentData } from '@/incident/IncidentScreen';
import type { Screen } from '@/navigation';

export const PLACEHOLDER = {
  replay: {
    region: 'Replay',
    play: 'Play replay',
    pause: 'Pause replay',
    seek: 'Replay time',
    end: 'End',
    speed: 'Replay speed in minutes per second',
    speedUnit: 'min/s',
    speedOption: (speed: number) => speed + ' minutes per second',
  },
  homeHref: '#/',

  screensLabel: 'Screens',
  screens: [
    { id: 'map', label: 'Map' },
    { id: 'overview', label: 'Overview' },
    { id: 'activity', label: 'Activity' },
    { id: 'settings', label: 'Settings' },
  ] satisfies Screen[],
  search: { placeholder: 'Search...', label: 'Search everything' },
  notifications: { label: 'Notifications', count: 3 },
  assistant: { label: 'Assistant', panelId: 'assistant-panel' },
  live: { liveLabel: 'Live', offLabel: 'Not live' },

  user: {
    name: 'Alex Doe',
    triggerLabel: 'Open the user menu',
    menuLabel: 'User menu',
    items: [
      { id: 'profile', label: 'Profile' },
      { id: 'preferences', label: 'Preferences' },
      { id: 'sign-out', label: 'Sign out', separatorBefore: true },
    ],
  },
};

// Selectable assets and circuits in the exercise snapshot.
const assets = [
  {"id": "243", "label": "Arlon", "detail": "220 kV · one circuit restored"},
  {"id": "328", "label": "Bastogne", "detail": "220 kV · one circuit remains out"},
  {"id": "389", "label": "Dessel-Zuid", "detail": "150 kV · one circuit remains out"},
  {"id": "411", "label": "Balen-Noord", "detail": "150 kV · one circuit restored"},
  {"id": "1234", "label": "Nevele", "detail": "380 kV · circuit out of service"},
  {"id": "1423", "label": "Waarschoot", "detail": "380 kV · affected circuit endpoint"},
] as const;

const circuits = [
  {"id": "220.142", "label": "220.142", "status": "Restored at 18:48"},
  {"id": "220.143", "label": "220.143", "status": "Out of service"},
  {"id": "380.141", "label": "380.141", "status": "Out of service · earthed"},
  {"id": "150.157", "label": "150.157", "status": "Out of service"},
  {"id": "150.158", "label": "150.158", "status": "Restored at 18:52"},
] as const;

const exerciseTime = (time: string) => `2027-01-19T${time}:00+01:00`;

const EARTHING_REPORTS = [
  { time: '16:10', source: 'Fire service', quote: 'The conductor is not earthed.', status: 'Field report' },
  { time: '16:57', source: 'Transmission update', quote: 'Line earthing recorded.', status: 'Wall update' },
] as const;
const EARTHING_CONFLICT = {
  id: 'earthing',
  title: 'Nevele · Earthing confirmation',
  status: 'Needs reconciliation',
  variant: 'conflict',
  detail: 'Reconcile the time of the field report with the transmission update before treating the status as current.',
  evidence: EARTHING_REPORTS.map(({ time, source, quote }) => `${time} · ${source} · ${quote}`),
} as const;

export const INCIDENT_PLACEHOLDER = {
  id: 'SYN-2027-S1',
  title: 'Winter storm Aurel',
  location: 'Belgium · Ardennes, Campine and East Flanders',
  description: 'Freezing rain and wet snow caused transmission circuit trips while coastal winds reduced offshore generation.',
  summary: 'One circuit is back in service at Arlon–Bastogne and one at Dessel–Balen. Their parallel circuits and the Nevele–Waarschoot line remain out.',
  status: 'Exercise snapshot · 20:20 CET',
  start: exerciseTime('14:00'),
  timeZone: 'Europe/Brussels',
  asOf: exerciseTime('20:20'),
  labels: {
    tabs: 'Incident views',
    overview: 'Overview',
    highlights: 'Highlights',
    attention: 'Needs attention',
    otherWork: 'Other open work',
    teams: 'Teams involved',
    gridMap: 'Grid map',
    viewMap: 'View on grid map',
    emptyAttention: 'No items need attention.',
    mapSelectionHint: 'Select a station or circuit to inspect its status.',
    site: 'Terminal site',
    actions: 'Open actions',
    people: 'People',
    conflicts: 'Open conflicts',
    elapsed: 'Time since start',
    started: 'Started',
    emptyActions: 'No open actions.',
    emptyPeople: 'No people listed.',
    emptyConflicts: 'No open conflicts.',
    timeline: { timeline: 'Timeline', log: 'Fact log', playhead: 'Selected fact time', filter: 'Filter the log…', empty: 'No facts match your filter.' },
  },
  overview: {
    source: 'Transmission wall update · 20:20 CET',
    priorityActionIds: ['nevele-check'],
    teams: [
      { id: 'transmission-team', title: 'Transmission team', detail: 'Tracks circuit trips, switches and restoration across affected stations.' },
      { id: 'regional-response', title: 'Regional response', detail: 'Coordinates updates across the affected stations.' },
      { id: 'field-team', title: 'Overhead lines', detail: 'Checks the affected transmission lines in the field.' },
    ],
    mapEvidence: { '380.141': EARTHING_REPORTS, '1234': EARTHING_REPORTS },
  },
  map: {
    scenarioId: 'S1',
    assets,
    circuits,
    labels: { network: 'Affected circuits', assets: 'Affected stations' },
  },
  timeline: [
    { id: 't5', time: exerciseTime('20:20'), source: 'Transmission wall update', title: 'Three circuits remain out', detail: 'The update lists 220.143, 150.157 and 380.141 as out of service.' },
    { id: 't4', time: exerciseTime('18:52'), source: 'Transmission wall update', title: 'Dessel–Balen circuit restored', detail: '150.158 returned to service. Parallel circuit 150.157 remains out.' },
    { id: 't3', time: exerciseTime('18:48'), source: 'Transmission wall update', title: 'Arlon–Bastogne circuit restored', detail: '220.142 returned to service. Parallel circuit 220.143 remains out.' },
    { id: 't2', time: exerciseTime('16:57'), source: 'Transmission wall update', title: 'Nevele line reported earthed', detail: 'The wall update records earthing of circuit 380.141 at 16:57.' },
    { id: 't1', time: exerciseTime('15:12'), source: 'Crisis room briefing', title: 'Both Arlon–Bastogne circuits trip', detail: 'The transmission team reported zero redundancy in southern Luxembourg province.' },
    { id: 't0', time: exerciseTime('14:00'), source: 'Exercise briefing', title: 'Crisis cells activated', detail: 'Orange weather alerts take effect for the coast and southeast.' },
  ],
  actions: [
    { id: 'nevele-check', title: 'Confirm Nevele field status', status: 'Waiting for response', detail: 'Regional coordination is waiting for field confirmation of the earthing report.' },
    { id: 'bastogne-repair', title: 'Coordinate repair for circuit 220.143', status: 'Awaiting repair plan', detail: 'The transmission team is tracking a repair plan for the remaining Arlon–Bastogne outage.' },
    { id: 'balen-repair', title: 'Confirm Dessel–Balen restoration sequence', status: 'Pending', detail: 'Confirm the remaining circuit’s restoration sequence with the infrastructure team.' },
  ],
  people: [
    { id: 'transmission', title: 'Thomas Lemaire', status: 'Transmission lead', detail: 'Tracks circuit trips, switches and restoration across affected stations.' },
    { id: 'south', title: 'Southern regional lead', status: 'Regional response', detail: 'Coordinates updates for Arlon and Bastogne.' },
    { id: 'north', title: 'Northern regional lead', status: 'Regional response', detail: 'Coordinates the Nevele and Dessel–Balen field updates.' },
    { id: 'field', title: 'Mathieu Collard', status: 'Overhead lines', detail: 'Infrastructure specialist for overhead transmission lines.' },
  ],
  conflicts: [
    EARTHING_CONFLICT,
  ],
  site: {
    title: 'Arlon–Bastogne · 220 kV schematic',
    stages: [
      { id: 's1', label: 'Sending station', nodes: [{ id: 'arlon', label: 'Arlon', status: '220 kV', tone: 'unknown', detail: 'Transmission terminal for both parallel circuits.' }] },
      { id: 's2', label: 'Parallel circuits', nodes: [
        { id: 'line142', label: '220.142', status: 'Restored', tone: 'normal', detail: 'Returned to service at 18:48 CET.' },
        { id: 'line143', label: '220.143', status: 'Out of service', tone: 'out', detail: 'Repair plan pending in the exercise snapshot.' },
      ] },
      { id: 's3', label: 'Receiving station', nodes: [{ id: 'bastogne', label: 'Bastogne', status: '220 kV', tone: 'unknown', detail: 'Opposite terminal for both parallel circuits.' }] },
    ],
  },
} satisfies IncidentData;
