import { ACTIES, MESSAGES, RELEASES, TABS } from '@/app/winter-storm/sources';
import type { Channel, Evidence, Figure, FigureId, Milestone, State } from '../model';

const root = 'data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/';
const workbook = 'logging/Crisis_Logging_SYN-2027-S1.xlsx';
const log = (sheet: string) => `${workbook}#${sheet}`;
export const from = <T>(at: string, value: T, file: string): Evidence<T> => ({ at, value, source: root + file });
const summary = 'email/2000_EXERCISE_Adequacy_evening_peak_summary.eml';
const offshore = log('Offshore storm cut-out');
const system = log('CCP - System Overview');
const actions = log('ACTIES');
const social = 'social/social_media_export.csv';

const scenario = {
  name: 'Storm Aurel', id: 'SYN-2027-S1', date: '2027-01-19', dateLabel: 'Tue 19 Jan 2027',
  start: '13:45', end: '21:00', offset: '+01:00',
};

const figures = {
  load: [
    from('13:45', { amount: '12.1', unit: 'GW', detail: '13.9 GW peak forecast' }, 'README.md'),
    from('20:00', { amount: '13.6', unit: 'GW', detail: 'Evening peak at 18:15' }, summary),
  ],
  margin: [from('20:00', { amount: '380', unit: 'MW', detail: 'Minimum at 18:10' }, summary)],
  offshore: [
    from('14:05', { status: 'Shutting down', detail: 'Gusts 31 m/s' }, offshore),
    from('14:50', { label: 'Offshore loss', amount: '1.9', unit: 'GW', detail: 'Vs forecast' }, offshore),
    from('19:20', { label: 'Offshore loss', amount: '1.9', unit: 'GW', detail: 'Vs forecast · +450 MW restarting' }, offshore),
    from('20:30', { label: 'Offshore generation', amount: '1.1', unit: 'GW' }, offshore),
  ],
  imports: [
    from('14:31', { status: 'Requested', detail: 'Emergency import · TenneT / RTE' }, actions),
    from('14:48', { status: 'Request closed', detail: 'Emergency import · TenneT / RTE' }, actions),
    from('18:00', { amount: '3.1', unit: 'GW', detail: 'Demand response 350 MW' }, 'transcripts/1800_transcript_Main_crisis_room.txt'),
    from('20:00', { amount: '3.1', unit: 'GW', detail: 'Maximum · demand response 350 MW' }, summary),
  ],
  shedding: [
    from('17:20', { status: 'Prepare', detail: 'Decision · tranches 7 & 8' }, system),
    from('17:22', { status: 'Prepared', detail: 'Tranches 7 & 8 · not activated' }, actions),
    from('20:30', { status: 'Released', detail: 'Tranches 7 & 8' }, 'notes/2020_Synoptic_post_its_export_CCP_w.txt'),
  ],
} satisfies Partial<Record<FigureId, Evidence<Figure>[]>>;

const initialWeather = 'teams/General.json';
const forecast = 'calls/1408_call_KMI_to_CCP.txt';
const forecastUpdate = 'calls/1747_call_KMI_to_CCP.txt';
const weather = {
  Coast: [
    from('14:00', 'Wind warning from 14:00.', initialWeather),
    from('14:08', 'Gusts up to 110 km/h · 14:00–19:00.', forecast),
    from('17:47', 'Coastal wind decreases after 19:00.', forecastUpdate),
  ],
  'Ardennes & Luxembourg': [
    from('14:00', 'Freezing rain and wet snow warning from 14:00.', initialWeather),
    from('14:08', 'Freezing rain until ~18:00, then snow. −4 to −7 °C tonight.', forecast),
    from('17:47', 'Freezing rain until ~18:30, then snow. Overnight refreezing risk.', forecastUpdate),
  ],
};

function fileMilestones(kind: Milestone['value']['kind'], label: string, files: string[]): Milestone[] {
  return files.map((file) => {
    const digits = file.split('/').at(-1)?.match(/(?:^|_)(\d{4})(?=[_.])/);
    if (!digits) throw new Error(`Missing milestone time in ${file}`);
    const [, time] = digits;
    return from(`${time.slice(0, 2)}:${time.slice(2)}`, { kind, label }, file);
  });
}

const milestones = [
  ...fileMilestones('Briefing', 'Briefing', ['1400', '1530', '1700', '1800', '2045'].map((time) => `transcripts/${time}_transcript_Main_crisis_room.txt`)),
  ...fileMilestones('EECOMM', 'EECOMM snapshot', ['1420', '1500', '1615', '1755', '1900', '2050'].map((time, index) => `eecomm/EECOMM_SYN-2027-S1_v0${index + 1}_${time}.pdf`)),
  ...RELEASES.flatMap(({ status, file }) => fileMilestones('Press', status === 'draft' ? 'Press draft' : 'Press release', [file])),
  ...fileMilestones('Press', 'News article', ['press/1655_news_De_Dagelijkse_Stroom.html', 'press/1720_news_De_Dagelijkse_Stroom.html', 'press/1840_news_L_cho_de_l_Ardenne.html']),
  ...fileMilestones('NCCN', 'NCCN form', ['forms/1656_Notification_form_NCCN_Elia_16.docx', 'forms/1745_NCCN_federal_alert_call_to_red.docx', 'forms/2040_NCCN_notification_update_end_o.docx']),
  from('21:00', { kind: 'Handover', label: 'Night shift handover' } as const, 'README.md'),
].sort((a, b) => a.at.localeCompare(b.at));

function incident(id: string, name: string, sheet: string, states: [string, State, string?][], lineIds: string[] = [], extra: Evidence<string>[] = [], station?: string) {
  const started = states[0][0];
  const relevantRows = TABS[sheet].rows.filter(({ time, text }) =>
    time >= started && text && (time !== '18:29' || sheet !== 'SUD Bastogne 220 kV')
    && !(id === '220.143' && /220\.142 remis en service|Creos et ORES informés/.test(text)));
  return {
    id, name, started, lineIds, station,
    states: states.map(([at, state, detail]) => from(at, { state, detail }, log(sheet))),
    phases: [
      ...relevantRows.map(({ time, text, row }) => from(time,
        sheet === 'SUD 220.142-143 Arlon' && time === '14:38' ? '220.142 déclenché.' : text,
        `${log(sheet)}:row ${row}`)),
      ...extra,
    ].sort((a, b) => a.at.localeCompare(b.at)),
  };
}

const arlon = 'SUD 220.142-143 Arlon';
const kempen = 'Kempen 150.157-158';
const incidents = [
  incident('380.141', 'Nevele–Waarschoot', '380-141 Nevele', [
    ['15:50', 'Out'], ['15:58', 'Out', 'Conductor on E40'],
    ['16:08', 'Out', '1.8 km from Nevele'], ['16:57', 'Earthed', 'E40 · 1.8 km from Nevele'],
    ['18:07', 'Earthed', 'Fire out 18:07'], ['20:40', 'Earthed', 'One lane open · repair 20 Jan'],
  ], ['380.141']),
  incident('220.142', 'Arlon–Bastogne', arlon, [
    ['14:38', 'Out'], ['14:39', 'Restored', 'Reclosed 14:39'], ['15:12', 'Out', 'South Luxembourg N-0'],
    ['18:48', 'Restored', 'Back in service 18:48'],
  ], ['220.142'], [from('14:39', 'Réenclenchement automatique réussi.', log(arlon))]),
  incident('220.143', 'Arlon–Bastogne', arlon, [
    ['15:12', 'Out'], ['18:10', 'Out', 'Broken spacers 31–33 · ≥24 h'],
  ], ['220.143']),
  incident('220 kV', 'Bastogne', 'SUD Bastogne 220 kV', [
    ['15:25', 'Degraded', 'Frozen disconnectors'], ['16:02', 'Degraded', '3 cm of ice'],
    ['17:30', 'Degraded', 'Heat guns in service'], ['18:20', 'Restored', 'Thawed 18:20'],
  ], [], [], 'Bastogne 220 kV'),
  incident('220.135', 'Bastogne–La Roche', 'SUD 220.135 La Roche', [
    ['15:42', 'Out'], ['17:38', 'Out', '25 cm of snow'], ['18:10', 'Out', 'Tower 57 arm · ≥1 day'],
    ['20:10', 'Earthed', 'Tower 57 · ≥1 day'],
  ], ['220.135'], [
    from('19:00', 'Crane required · Defence 4×4 requested via NCCN.', actions),
  ]),
  incident('380.345', 'Huy–Trois-Ponts', 'SUD 380.345 Huy-T-Ponts', [
    ['16:30', 'Out', 'Icing'], ['16:36', 'Out', '380.346 in service'],
  ], ['380.345'], [from('20:20', 'Helicopter inspection at first light.', actions)]),
  incident('150.157 / 150.158', 'Dessel-Zuid–Balen-Noord', kempen, [
    ['16:20', 'Out', '150.157 out'], ['16:24', 'Out', '150.158 also out · Balen dark'],
    ['18:52', 'N-0', '150.158 back · 150.157 out'], ['19:10', 'N-0', '150.157 contractor 07:00'],
  ], ['150.157', '150.158']),
  incident('150 kV GIS', 'Herstal-Zoning', 'SUD Herstal-Zoning GIS', [
    ['17:05', 'Degraded', 'Smoke · JDB 1'], ['17:40', 'Degraded', 'No SF6 leak'],
    ['17:50', 'Degraded', 'Coupling VT'], ['18:40', 'Degraded', 'All feeders on JDB 2'],
  ], [], [from('21:00', 'Replace coupling VT · recovery takes days.', log('overview'))], 'Herstal-Zoning 150 kV'),
  incident('EMS', 'Main EMS', 'EMS back-up', [
    ['16:05', 'Out', 'Cooling failure'], ['17:40', 'Degraded', 'Back-up usable 17:40'],
    ['19:50', 'Degraded', 'Main EMS restore ~6 h'],
  ], [], [from('21:00', 'Main EMS restore planned from 22:00 · ~6 h.', log('overview'))]),
];

const assetOverrides = {
  '150.158': [
    from('16:24', 'Out', log(kempen)),
    from('18:52', 'N-0', log(kempen)),
  ],
  '150.157': [from('16:20', 'Out', log(kempen))],
  '220.149': [from('15:12', 'N-0', log(arlon)), from('18:48', 'Restored', log(arlon))],
  '220.150': [from('15:12', 'N-0', log(arlon)), from('18:48', 'Restored', log(arlon))],
} satisfies Record<string, Evidence<State>[]>;

const corrections = {
  offshore: from('20:14', 'Correction sent · partner receipt unconfirmed', 'email/2014_EXERCISE_Correction_offshore_figure.eml'),
  handover: from('20:55', 'Handover · verify all partners have 1.9 GW', 'email/2055_EXERCISE_Draft_handover_note_night_shift.eml'),
  tranches: from('18:32', 'Prepared only', 'email/1832_EXERCISE_CORRECTION_NCCN_update_18_00.eml'),
  kempen: from('19:05', '38.000', actions),
};

const disclosures = [
  from('15:02', { issue: 'offshore' as const, recipient: 'Belga', wrong: '2.8 GW (installed capacity)' }, 'email/1502_EXERCISE_Elia_statement_storm_Aurel.eml'),
  from('15:05', { issue: 'offshore' as const, recipient: '@Elia_synthetic', wrong: '2.8 GW (installed capacity)' }, social),
  from('17:00', { issue: 'offshore' as const, recipient: 'CCC update v2', wrong: '2.8 GW (installed capacity)' }, 'email/1700_EXERCISE_Elia_update_v2_storm_Aurel.eml'),
  from('17:20', { issue: 'kempen' as const, recipient: 'De Dagelijkse Stroom', wrong: '83.000' }, 'press/1720_news_De_Dagelijkse_Stroom.html'),
  from('18:05', { issue: 'tranches' as const, recipient: 'NCCN update 18:00', wrong: 'Activated' }, 'email/1805_EXERCISE_NCCN_situation_update_18_00_ele.eml'),
  from('18:20', { issue: 'offshore' as const, recipient: '@FOD_Eco_synthetic', wrong: '2.8 GW (installed capacity)' }, social),
] as const;

const brigade = 'whatsapp/WhatsApp Chat - Elia - Brandweer E40 Nevele.txt';
const waits = [
  {
    request: from('16:10', { text: 'E40 fire brigade · 380.141 · keep 30 m away', party: 'E40 fire brigade', asset: '380.141' }, brigade),
    trigger: from('16:57', 'Earthed', log('380-141 Nevele')),
    informed: from('17:41', 'Cleared to approach', 'calls/1741_call_CCNO_to_Fire_rescue.txt'),
    accepted: from('17:42', 'Acknowledged', brigade),
  },
  {
    request: from('15:30', { text: 'Creos · 220.142 · requested updates on changes', party: 'Creos / ORES', asset: '220.142' }, 'calls/1530_call_CC_Sud_to_Neighbouring_TSO.txt'),
    trigger: from('18:48', 'Back in service', log(arlon)),
    informed: from('19:40', 'Restoration update sent', 'email/1940_EXERCISE_Update_south_Luxembourg_220_142.eml'),
  },
];

const actionUpdates: Record<string, Evidence<string>> = {
  '15:20': from('16:33', 'closed', log(arlon)),
  '15:58': from('16:08', 'closed', log('380-141 Nevele')),
  '16:15': from('17:40', 'closed', log('EMS back-up')),
  '16:31': from('18:05', 'closed', log('Bemanning posten')),
  '16:40': from('17:48', 'closed', log(kempen)),
  '17:02': from('17:20', 'closed', system),
  '17:22': from('20:30', 'closed', 'notes/2020_Synoptic_post_its_export_CCP_w.txt'),
  '17:25': corrections.offshore,
  '19:12': waits[1].informed,
  '19:20': from('20:40', 'closed', log('380-141 Nevele')),
};

function asChannel(kind: string, channel: string): Channel | undefined {
  switch (kind) {
    case 'chat': return channel.startsWith('Teams') ? 'Teams' : 'WhatsApp';
    case 'call': return 'Call';
    case 'email': return 'E-mail';
    case 'press': return 'Press';
    case 'social': return 'Social';
  }
}

// Source text disambiguates these short messages that the export classifier mislabeled.
const verifiedMessageLanguages: Record<string, string> = {
  'Ok, dank. We gaan verder.': 'nl',
  'Excuses, 380.141 is geaard aan beide kanten sinds 16u57. Jullie mogen dichterbij. Patrouilleur bevestigt ter plaatse.': 'nl',
  'Wegpolitie: geleider weg, ze openen linkerrijstrook rond 20u40 na veiligheidscheck.': 'nl',
  'Je rentre. 380.345 rien vu de la route, trop sombre. Hélico demain?': 'fr',
};

const messages = [
  ...MESSAGES.flatMap(({ time, kind, channel, lang, text, file }) => {
    const value = asChannel(kind, channel);
    return value ? [from(time, { channel: value, lang: verifiedMessageLanguages[text] ?? lang, text }, file)] : [];
  }),
  ...RELEASES.filter(({ status }) => status === 'published').map(({ time, lang, title, file }) =>
    from(time, { channel: 'Press' as const, lang, text: title }, file)),
].sort((a, b) => b.at.localeCompare(a.at));

export const s1 = {
  scenario, figures, weather, messages, incidents, assetOverrides, milestones, disclosures, corrections, waits, actionUpdates,
  warning: from('14:00', 'Code orange', initialWeather),
  weatherBulletin: from('14:12', '@KMI_synthetic · Code oranje, windstoten tot 110 km/u en ijzel in de Ardennen.', social),
  conflict: from('16:08', '380.141 location · 7.9 km reported → 1.8 km on site', log('380-141 Nevele')),
  facts: {
    offshore: from('14:50', '1.9 GW', offshore),
    kempen: from('16:44', '38.000', log(kempen)),
    tranches: from('17:20', 'Prepared only', system),
  },
  actions: ACTIES.map(({ time, ...value }) => from(time, value, actions)),
};
