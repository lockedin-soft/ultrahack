import type { SourceKind } from '@/incident/model';
import { MESSAGES, TABS } from './sources';

type FactDefinition = {
  id: string;
  title: string;
  subject: string;
  workbook: Record<string, readonly number[] | 'all'>;
  messages: RegExp;
  disagreement?: { from: string; resolvedAt?: string };
};

// The workbook has no cross-channel fact IDs. These associations use explicit
// workbook row numbers and topic-specific references in the original messages.
// One report can provide evidence for several facts, such as a federal update.
const definitions: readonly FactDefinition[] = [
  {
    id: 'offshore-loss', title: 'Offshore generation lost', subject: 'Offshore wind',
    workbook: { 'Offshore storm cut-out': [2, 3, 4], 'CCP - System Overview': [2, 3, 4] },
    messages: /offshore.{0,80}(?:loss|stopp|shutdown|cut-out|[12][.,][89])|(?:wind farm|windpark|parcs? éolien)|[12][.,][89]\s*(?:GW|gigawatt)|1[.,]900\s*MW|installed capacity 2[.,]8/i,
    disagreement: { from: '14:49', resolvedAt: '20:14' },
  },
  {
    id: 'kempen-customers', title: 'Customers without power in Kempen', subject: 'Kempen',
    workbook: { 'Kempen 150.157-158': [4, 6, 10, 12, 14, 15], 'NCCN liaison': [6] },
    messages: /(?:38|83|21)[.,]000|\b(?:38|83|21)k\b|(?:kempen|mol.{0,12}balen).{0,80}(?:customer|supply|stroom|hersteld|re-supplied|all back)/i,
    disagreement: { from: '16:52', resolvedAt: '18:33' },
  },
  {
    id: 'peak-tranche', title: 'Load-shedding tranche 7 status', subject: 'Evening peak',
    workbook: { 'CCP - System Overview': [8, 10], 'NCCN liaison': [4, 5] },
    messages: /tranche(?:s)?\s*(?:7|seven)|tranches? (?:released|stay prepared)|load[ -]shedding.{0,60}(?:prepar|activat|needed)|plan de délestage/i,
    disagreement: { from: '18:05', resolvedAt: '18:32' },
  },
  {
    id: 'nevele-location', title: 'Conductor location at the E40 crossing', subject: 'Nevele',
    workbook: { '380-141 Nevele': [2, 3, 4, 5, 7, 9] },
    messages: /(?:7[.,]9|1[.,]8)\s*km|Lovendegem|(?:E40|Nevele).{0,80}(?:conductor|geleider|kabel|crossing|kruising|câble)|(?:conductor|geleider|kabel|câble).{0,80}(?:E40|Nevele)/i,
    disagreement: { from: '15:58', resolvedAt: '16:10' },
  },
  {
    id: 'nevele-earthing', title: 'Earthing of line 380.141', subject: 'Nevele',
    workbook: { '380-141 Nevele': [6, 8, 11, 12, 16, 24] },
    messages: /(?:E40|380[.-]141|Nevele|fire brigade|brandweer).{0,140}(?:earth|geaard|aarding|mise à la terre)|(?:earth|geaard|aarding).{0,100}(?:E40|380[.-]141|fire brigade|brandweer)/i,
  },
  {
    id: 'nevele-lanes', title: 'E40 lane closure and reopening', subject: 'Nevele',
    workbook: { '380-141 Nevele': [4, 19, 20, 21, 22, 23] },
    messages: /(?:E40|Brugge|Bruges).{0,85}(?:reopen|closure|closed|afgesloten|rijstrook|verkeer|one lane)|(?:reopen|closed|rijstrook|one lane).{0,80}E40/i,
  },
  {
    id: 'arlon-supply', title: 'Supply and circuit restoration in South Luxembourg', subject: 'Arlon–Bastogne',
    workbook: { 'SUD 220.142-143 Arlon': 'all', 'CCP - System Overview': [5, 6], 'NCCN liaison': [6] },
    messages: /220[. -]14[239]|220[. -]150|arlon.{0,80}(?:circuit|liaison|n-0)|(?:south|sud)[ -]luxembourg.{0,80}(?:n-[01]|supply|aliment)|Creos.{0,80}(?:n-0|remise en service)/i,
  },
  {
    id: 'bastogne-switching', title: 'Icing and switching at Bastogne 220 kV', subject: 'Bastogne',
    workbook: { 'SUD Bastogne 220 kV': 'all', 'SUD 220.142-143 Arlon': [9, 11] },
    messages: /heat guns|canons à chaleur|(?:bastogne|disconnector|sectionneur).{0,100}(?:frozen|gelés|icing|iced|dégel|switch|manoeuv)|(?:frozen|gelés|dégel|sectionneur).{0,100}bastogne/i,
    disagreement: { from: '18:29' },
  },
  {
    id: 'la-roche-trip', title: 'Trip and repair of circuit 220.135', subject: 'La Roche',
    workbook: { 'SUD 220.135 La Roche': 'all' },
    messages: /220[. -]135|la roche|(?:tower|pylône) 57/i,
    disagreement: { from: '16:46' },
  },
  {
    id: 'herstal-busbar', title: 'Herstal busbar outage and feeder restoration', subject: 'Herstal-Zoning',
    workbook: { 'SUD Herstal-Zoning GIS': 'all', 'SOC Security': [3] },
    messages: /herstal|(?:gis|busbar|départs).{0,50}(?:SF6|smoke|RESA)|SF6/i,
  },
  {
    id: 'huy-circuit', title: 'Huy–T-Ponts circuit availability', subject: 'Huy',
    workbook: { 'SUD 380.345 Huy-T-Ponts': 'all' },
    messages: /380[. -]34[56]|Huy.{0,12}Ponts/i,
  },
  {
    id: 'ems-failover', title: 'Back-up EMS takeover', subject: 'Grid control',
    workbook: { 'EMS back-up': [2, 3, 5, 6, 7, 8, 9] },
    messages: /\bEMS\b|\bAGC\b|\bICCP\b/i,
  },
  {
    id: 'critical-staffing', title: 'Staffing of critical substations', subject: 'Grid control',
    workbook: { 'Bemanning posten': 'all', 'EMS back-up': [4], 'SOC Security': [7] },
    messages: /switching agents?|schakelagent|manned substations|posten.{0,40}bemand|zuienkerke.{0,45}(?:bemand|SA staat)/i,
  },
  {
    id: 'evening-margin', title: 'Supply margin at the evening peak', subject: 'Evening peak',
    workbook: { 'CCP - System Overview': [7, 8, 9, 10], 'NCCN liaison': [3, 6] },
    messages: /(?:evening peak|pointe du soir|avondpiek|demand response|margin restored|13[.,][69]\s*GW|700\s*MW|call to reduce consumption|consumption call)/i,
  },
];

// Display readings are concise summaries of specific workbook entries. Each
// inherits its source row's time so a summary cannot leak a later replay state.
const readings: Record<string, readonly [tab: string, row: number, value: string][]> = {
  'offshore-loss': [['Offshore storm cut-out', 4, '1.9 GW lost']],
  'kempen-customers': [
    ['Kempen 150.157-158', 6, 'About 38,000 customers affected'],
    ['Kempen 150.157-158', 12, 'About 21,000 still without power'],
    ['Kempen 150.157-158', 15, 'All medium-voltage substations re-supplied'],
  ],
  'peak-tranche': [
    ['CCP - System Overview', 8, 'Prepared for the peak'],
    ['NCCN liaison', 5, 'Prepared, not activated'],
    ['CCP - System Overview', 10, 'Peak passed without activation'],
  ],
  'nevele-location': [['380-141 Nevele', 7, 'E40 crossing, 1.8 km from Nevele']],
  'nevele-earthing': [
    ['380-141 Nevele', 6, 'Line open at both ends'],
    ['380-141 Nevele', 12, 'Earthed at both ends'],
  ],
  'nevele-lanes': [['380-141 Nevele', 23, 'One lane reopened']],
  'arlon-supply': [
    ['SUD 220.142-143 Arlon', 4, 'Supplied in N-0 via 220.149/150'],
    ['SUD 220.142-143 Arlon', 14, '220.142 restored; 220.143 still out'],
  ],
  'bastogne-switching': [
    ['SUD Bastogne 220 kV', 2, 'Frozen disconnectors prevented switching'],
    ['SUD Bastogne 220 kV', 10, 'Disconnectors thawed; switching possible'],
  ],
  'la-roche-trip': [
    ['SUD 220.135 La Roche', 2, 'Trip reported at 15:42'],
    ['SUD 220.135 La Roche', 6, 'Tower 57 damage prevents restoration'],
    ['SUD 220.135 La Roche', 8, 'Circuit isolated and earthed'],
  ],
  'herstal-busbar': [
    ['SUD Herstal-Zoning GIS', 2, 'Busbar 1 tripped; smoke reported'],
    ['SUD Herstal-Zoning GIS', 9, 'All feeders restored on busbar 2'],
  ],
  'huy-circuit': [['SUD 380.345 Huy-T-Ponts', 2, '380.345 out; 380.346 in service']],
  'ems-failover': [
    ['EMS back-up', 2, 'Switchover started after main EMS failed'],
    ['EMS back-up', 7, 'Back-up EMS available to dispatchers'],
    ['EMS back-up', 8, 'AGC and automatic reserves restored'],
  ],
  'critical-staffing': [
    ['Bemanning posten', 12, 'All staffed except Zuienkerke-Oost'],
    ['Bemanning posten', 13, 'All critical substations staffed'],
  ],
  'evening-margin': [
    ['CCP - System Overview', 7, 'Shortfall of up to 700 MW forecast'],
    ['CCP - System Overview', 9, 'Margin restored with imports and demand response'],
  ],
};

export type FactReport = {
  id: string;
  at: string;
  kind: SourceKind;
  source: string;
  message: string;
  reporter?: string;
  hidden?: boolean;
};

const messages = MESSAGES.map((message, index) => ({
  id: `message-${index}`,
  at: message.time,
  kind: message.kind,
  source: message.channel.replaceAll(' · ', ', '),
  message: message.text,
  reporter: message.sender.trim() || undefined,
}));

export const WINTER_STORM_FACTS = definitions.map(({ workbook, messages: match, ...fact }) => {
  const entries = Object.entries(workbook).flatMap(([tab, includedRows]) =>
    (TABS[tab]?.rows ?? []).filter(({ row }) => includedRows === 'all' || includedRows.includes(row))
      .map((row): FactReport => ({
        id: `${tab}-${row.row}`,
        at: row.time,
        kind: 'log',
        source: row.cell ? `${tab} (${row.cell})` : tab,
        message: [row.text, row.action].filter(Boolean).join('\n'),
        hidden: row.hidden,
      })),
  );
  return {
    ...fact,
    readings: (readings[fact.id] ?? []).flatMap(([tab, row, value]) => {
      const report = entries.find(({ id }) => id === `${tab}-${row}`);
      return report ? [{ at: report.at, value, reportId: report.id }] : [];
    }).sort((a, b) => b.at.localeCompare(a.at)),
    reports: [...entries, ...messages.filter(({ message }) => match.test(message))]
      .sort((a, b) => b.at.localeCompare(a.at)),
  };
});
