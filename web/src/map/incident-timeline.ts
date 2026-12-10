/*
  State changes of grid assets in the three synthetic crisis scenarios.

  Every entry comes from a logged fact in data/1_dataset_for_teams/<scenario>/: the logging workbook tab and row
  time, a Teams or WhatsApp message, or an EECOMM export. `source` names the file and the entry; `note` is the
  logged fact in English. Nothing here is invented: an asset is only listed from the time a source logs it.

  States follow the "Map colours and highlighting" doc:
  - out: out of service and still a problem (customers off, a hazard, or cause still being assessed);
  - atRisk: in service but one more fault would hurt (N-0, single circuit left, iced equipment);
  - restored: back in service (shown for 60 minutes, then it returns to the background grid);
  - planned: out for planned works;
  - underControl: out but isolated or earthed, no impact, repair planned.

  Times are local (Europe/Brussels) on the scenario day.
*/

export type AssetState = 'out' | 'atRisk' | 'restored' | 'planned' | 'underControl';

/** A circuit is named by its circuit ID and its two end stations, because some circuit IDs repeat in the grid. */
export type AssetRef = { circuit: string; from: string; to: string } | { station: string };

export type StateChange = {
  at: string;
  state: AssetState;
  note: string;
  source: string;
  /** A line label such as an earthing state. It holds until the next change. */
  label?: string;
  /** A fact about the asset that two sources report differently. The state itself is not in doubt. */
  disputed?: string;
};

export type IncidentAsset = { ref: AssetRef; changes: StateChange[] };

export type Scenario = {
  id: string;
  label: string;
  title: string;
  date: string;
  start: string;
  end: string;
  /** The moment that the map opens at. */
  initial: string;
  assets: IncidentAsset[];
};

const S1 = 'SYN-2027-S1_Winter_storm_icing';
const S2 = 'SYN-2027-S2_Substation_fire_380kV';
const S3 = 'SYN-2027-S3_Cyber_and_sabotage';
const log = (scenario: string, tab: string, time: string) =>
  `${scenario}/logging/Crisis_Logging_${scenario.slice(0, 11)}.xlsx › ${tab} ${time}`;

export const SCENARIOS: Scenario[] = [
  {
    id: 'S1',
    label: 'Winter storm Aurel',
    title: 'Winter storm Aurel',
    date: '2027-01-19',
    start: '13:45',
    end: '21:00',
    initial: '17:45',
    assets: [
      {
        ref: { circuit: '220.142', from: 'Arlon 220 kV', to: 'Bastogne 220 kV' },
        changes: [
          { at: '14:38', state: 'out', note: '220.142 tripped (conductor galloping?).', source: log(S1, 'SUD 220.142-143 Arlon', '14h38') },
          { at: '14:39', state: 'restored', note: 'Automatic reclosure successful at 14:39.', source: log(S1, 'SUD 220.142-143 Arlon', '14h38') },
          { at: '15:12', state: 'out', note: '220.142 and 220.143 tripped, reclosure failed.', source: log(S1, 'SUD 220.142-143 Arlon', '15h12') },
          { at: '18:48', state: 'restored', note: '220.142 back in service.', source: log(S1, 'SUD 220.142-143 Arlon', '18h48') },
        ],
      },
      {
        ref: { circuit: '220.143', from: 'Arlon 220 kV', to: 'Bastogne 220 kV' },
        changes: [
          { at: '15:12', state: 'out', note: '220.142 and 220.143 tripped, reclosure failed.', source: log(S1, 'SUD 220.142-143 Arlon', '15h12') },
          { at: '18:48', state: 'underControl', note: 'Broken spacers at towers 31-33, not restorable for at least 24 h. No impact once 220.142 is back (18:48).', source: log(S1, 'SUD 220.142-143 Arlon', '18h10, 18h48') },
        ],
      },
      {
        ref: { circuit: '220.149', from: 'Gorcy 220 kV', to: 'Arlon-Sud 220 kV' },
        changes: [
          { at: '15:12', state: 'atRisk', note: 'Arlon / South Luxembourg fed in N-0 via 220.149/150.', source: log(S1, 'SUD 220.142-143 Arlon', '15h12') },
          { at: '18:48', state: 'restored', note: 'Region back to partial N-1 with 220.142 in service.', source: log(S1, 'SUD 220.142-143 Arlon', '18h48, 19h40') },
        ],
      },
      {
        ref: { circuit: '220.150', from: 'Musson 220 kV', to: 'Gorcy 220 kV' },
        changes: [
          { at: '15:12', state: 'atRisk', note: 'Arlon / South Luxembourg fed in N-0 via 220.149/150.', source: log(S1, 'SUD 220.142-143 Arlon', '15h12') },
          { at: '18:48', state: 'restored', note: 'Region back to partial N-1 with 220.142 in service.', source: log(S1, 'SUD 220.142-143 Arlon', '18h48, 19h40') },
        ],
      },
      {
        ref: { circuit: '220.135', from: 'Bastogne 220 kV', to: 'La Roche-en-Ardenne 220 kV' },
        changes: [
          { at: '15:42', state: 'out', note: '220.135 Bastogne-La Roche tripped, reclosure failed.', source: log(S1, 'SUD 220.135 La Roche', '15h42') },
          { at: '16:46', state: 'out', note: 'A second source reports the trip at 16:42.', source: `${S1}/teams/General.json 16:46`, disputed: 'Trip time: 15:42 (logging, EECOMM) or 16:42 (Teams)' },
          { at: '20:10', state: 'underControl', note: 'Line isolated and earthed. Tower 57 arm damaged, repair at least 1 day.', source: log(S1, 'SUD 220.135 La Roche', '18h10, 20h10'), label: 'EARTHED 20:10', disputed: 'Trip time: 15:42 (logging, EECOMM) or 16:42 (Teams)' },
        ],
      },
      {
        ref: { circuit: '380.141', from: 'Nevele 380 kV', to: 'Waarschoot 380 kV' },
        changes: [
          { at: '15:50', state: 'out', note: '380.141 Nevele-Waarschoot tripped on distance protection, reclosure failed.', source: log(S1, '380-141 Nevele', '15u50') },
          { at: '16:04', state: 'out', note: 'Conductor on the E40. Line open at both ends, NOT earthed.', source: log(S1, '380-141 Nevele', '15u58, 16u04'), label: 'NOT EARTHED' },
          { at: '16:57', state: 'out', note: '380.141 earthed at both ends. Fire brigade may extinguish.', source: log(S1, '380-141 Nevele', '16u57'), label: 'EARTHED 16:57' },
          { at: '20:15', state: 'underControl', note: 'Conductor removed from the E40. Line stays earthed and out until repair.', source: log(S1, '380-141 Nevele', '20u15, 20u52'), label: 'EARTHED 16:57' },
        ],
      },
      {
        ref: { circuit: '380.345', from: 'Huy 380 kV', to: 'Trois-Ponts 380 kV' },
        changes: [
          { at: '16:30', state: 'out', note: '380.345 tripped (icing), reclosure failed.', source: log(S1, 'SUD 380.345 Huy-T-Ponts', '16h30') },
          { at: '20:20', state: 'underControl', note: 'Helicopter inspection planned at first light.', source: log(S1, 'ACTIES', '20:20') },
        ],
      },
      {
        ref: { circuit: '380.346', from: 'Huy 380 kV', to: 'Trois-Ponts 380 kV' },
        changes: [
          { at: '16:30', state: 'atRisk', note: 'Ardennes on a single 380 kV circuit. 380.346 loading monitored.', source: log(S1, 'SUD 380.345 Huy-T-Ponts', '16h30, 16h36') },
        ],
      },
      {
        ref: { circuit: '150.157', from: 'Dessel-Zuid 150 kV', to: 'Balen-Noord 150 kV' },
        changes: [
          { at: '16:20', state: 'out', note: '150.157 Dessel-Zuid - Balen-Noord out, reclosure failed.', source: log(S1, 'Kempen 150.157-158', '16u20') },
          { at: '19:10', state: 'underControl', note: 'Tree between towers 12 and 13. Repair tomorrow 07:00.', source: log(S1, 'Kempen 150.157-158', '17u15, 19u10') },
        ],
      },
      {
        ref: { circuit: '150.158', from: 'Dessel-Zuid 150 kV', to: 'Balen-Noord 150 kV' },
        changes: [
          { at: '16:24', state: 'out', note: '150.158 also out (overload after 150.157 and icing). Balen-Noord de-energised.', source: log(S1, 'Kempen 150.157-158', '16u24') },
          { at: '18:52', state: 'restored', note: '150.158 back in service, Balen-Noord energised (N-0).', source: log(S1, 'Kempen 150.157-158', '18u52') },
        ],
      },
      {
        ref: { station: 'Bastogne 220 kV' },
        changes: [
          { at: '15:25', state: 'atRisk', note: 'Frozen disconnectors, remote switching impossible.', source: log(S1, 'SUD Bastogne 220 kV', '15h25') },
          { at: '18:45', state: 'atRisk', note: 'Disconnectors thawed 18:20. Technician stays overnight (risk of refreezing).', source: log(S1, 'SUD Bastogne 220 kV', '18h20, 18h45') },
        ],
      },
      {
        ref: { station: 'Balen-Noord 150 kV' },
        changes: [
          { at: '16:24', state: 'out', note: 'Balen-Noord de-energised. About 38,000 Fluvius customers affected (16:44).', source: log(S1, 'Kempen 150.157-158', '16u24, 16u44') },
          { at: '18:52', state: 'atRisk', note: 'Energised again through 150.158 only (N-0).', source: log(S1, 'Kempen 150.157-158', '18u52') },
        ],
      },
      {
        ref: { station: 'Herstal-Zoning 150 kV' },
        changes: [
          { at: '17:05', state: 'out', note: 'Busbar 1 tripped, smoke in the GIS building. Partial loss of 4 MV feeders.', source: log(S1, 'SUD Herstal-Zoning GIS', '17h05, 17h08') },
          { at: '18:40', state: 'atRisk', note: 'All feeders moved to busbar 2, busbar 1 out of service.', source: log(S1, 'SUD Herstal-Zoning GIS', '18h40') },
        ],
      },
    ],
  },
  {
    id: 'S2',
    label: 'S2',
    title: 'Substation fire 380 kV',
    date: '2027-02-11',
    start: '07:35',
    end: '13:00',
    initial: '08:00',
    assets: [
      {
        ref: { circuit: '380.231', from: 'Dilbeek 380 kV', to: 'Sint-Pieters-Leeuw-West 380 kV' },
        changes: [
          { at: '07:35', state: 'planned', note: 'Open for maintenance (starting situation).', source: `${S2}/README.md` },
          { at: '08:35', state: 'restored', note: 'Maintenance aborted. SPL-West 380 kV energised via 380.231.', source: log(S2, 'CCP - System Overview', '08:35:00') },
        ],
      },
      {
        ref: { circuit: '380.232', from: 'Dilbeek 380 kV', to: 'Sint-Pieters-Leeuw-West 380 kV' },
        changes: [
          { at: '07:35', state: 'planned', note: 'Open for maintenance. Not closed: team on a tower.', source: `${S2}/README.md; ${S2}/teams/CCP_CCI.json 08:03` },
        ],
      },
      ...(['380.262', '380.263'] as const).map((circuit): IncidentAsset => ({
        ref: { circuit, from: 'Linkebeek 380 kV', to: 'Pepingen 380 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'Linkebeek 380 kV infeed from Pepingen lost (380.262/263).', source: log(S2, 'Linkebeek 380-150', '07u44') },
          { at: '10:35', state: 'underControl', note: 'Fire at Pepingen extinguished. Out until Pepingen is repaired (weeks).', source: log(S2, 'Pepingen 380 brand', '10u35') + '; overview' },
        ],
      })),
      ...(['380.284', '380.285', '380.286'] as const).map((circuit): IncidentAsset => ({
        ref: { circuit, from: 'Courcelles 380 kV', to: 'Pepingen 380 kV' },
        changes: [
          { at: '07:42', state: 'out', note: 'Busbar protection tripped all 380 kV bays at Pepingen.', source: log(S2, 'Pepingen 380 brand', '07u42') },
          { at: '10:35', state: 'underControl', note: 'Fire at Pepingen extinguished. Out until Pepingen is repaired (weeks).', source: log(S2, 'Pepingen 380 brand', '10u35') + '; SUD Courcelles 380 09h30' },
        ],
      })),
      {
        ref: { circuit: '380.326', from: 'Courcelles 380 kV', to: 'Fleurus-Ouest tap 380 kV' },
        changes: [
          { at: '07:44', state: 'out', note: '380.326/327 tripped on overload after the loss of Pepingen. Courcelles 380 kV de-energised.', source: log(S2, 'SUD Courcelles 380', '07h44') },
          { at: '08:31', state: 'restored', note: '380.326 re-energised from Fleurus.', source: log(S2, 'SUD Courcelles 380', '08h31') },
        ],
      },
      {
        ref: { circuit: '380.327', from: 'Courcelles 380 kV', to: 'Fleurus-Ouest tap 380 kV' },
        changes: [
          { at: '07:44', state: 'out', note: '380.326/327 tripped on overload after the loss of Pepingen.', source: log(S2, 'SUD Courcelles 380', '07h44') },
          { at: '08:39', state: 'restored', note: '380.327 back in service.', source: log(S2, 'SUD Courcelles 380', '08h39') },
        ],
      },
      {
        ref: { station: 'Pepingen 380 kV' },
        changes: [
          { at: '07:42', state: 'out', note: 'Fire on TR2. Busbar protection tripped all 380 kV bays.', source: log(S2, 'Pepingen 380 brand', '07u41, 07u42') },
          { at: '10:35', state: 'underControl', note: 'Fire extinguished. TR2 total loss, out of service for weeks.', source: log(S2, 'Pepingen 380 brand', '10u35, 10u50, 12u10') },
        ],
      },
      {
        ref: { station: 'Courcelles 380 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'De-energised after 380.326/327 tripped. Charleroi region without power.', source: log(S2, 'SUD Courcelles 380', '07h44, 07h45') },
          { at: '08:31', state: 'restored', note: 'Courcelles 380 kV energised via Fleurus.', source: log(S2, 'SUD Courcelles 380', '08h31') },
          { at: '10:15', state: 'atRisk', note: 'Fed only via Fleurus: N-1 margin limited, south import max 1,100 MW.', source: log(S2, 'SUD Courcelles 380', '10h15') },
        ],
      },
      {
        ref: { station: 'Charleroi 150 kV' },
        changes: [
          { at: '07:45', state: 'out', note: 'All Courcelles 150 kV feeders de-energised, Charleroi region without power.', source: log(S2, 'SUD Courcelles 380', '07h45') },
          { at: '08:48', state: 'restored', note: 'Charleroi 150 kV energised. ORES restores in 50 MW steps.', source: log(S2, 'SUD Courcelles 380', '08h48') },
        ],
      },
      {
        ref: { station: 'Linkebeek 380 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'Infeed from Pepingen lost (380.262/263). De-energised (confirmed 07:52).', source: log(S2, 'Linkebeek 380-150', '07u44, 07u52') },
          { at: '08:47', state: 'restored', note: 'Linkebeek 380 kV energised via SPL-West.', source: log(S2, 'Linkebeek 380-150', '08u47') },
          { at: '09:20', state: 'atRisk', note: 'Linkebeek 380 kV stays fed via SPL-West only (single feed).', source: log(S2, 'Linkebeek 380-150', '09u20') },
        ],
      },
      {
        ref: { station: 'Linkebeek 150 kV' },
        changes: [
          { at: '07:44', state: 'out', note: '150 kV partly out after the loss of the Pepingen infeed.', source: log(S2, 'Linkebeek 380-150', '07u44, 07u52') },
          { at: '09:20', state: 'restored', note: 'Linkebeek 150 kV fully back.', source: log(S2, 'Linkebeek 380-150', '09u20') },
        ],
      },
      {
        ref: { station: 'Brussels-Sud 150 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'De-energised (Linkebeek infeed lost). Sibelga customers partly without power.', source: log(S2, 'Brussels-Sud 150', '07u44, 07u50') },
          { at: '08:56', state: 'out', note: 'Re-energisation at 08:55 failed: one of the two cables faulty.', source: log(S2, 'Brussels-Sud 150', '08u56, 09u02') },
          { at: '09:40', state: 'restored', note: 'Energised again via the second cable.', source: log(S2, 'Brussels-Sud 150', '09u40') },
        ],
      },
      {
        ref: { station: 'Brussels-Zoning 150 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'Brussels-Zoning 150 kV de-energised.', source: log(S2, 'Brussels-Zoning 150', '07u44') },
          { at: '09:10', state: 'restored', note: 'Brussels-Zoning energised again.', source: log(S2, 'Brussels-Zoning 150', '09u10') },
        ],
      },
      {
        ref: { station: 'Halle-Zuid 150 kV' },
        changes: [
          { at: '07:44', state: 'out', note: 'Halle-Zuid 150 kV de-energised. About 120,000 Fluvius customers (08:30).', source: log(S2, 'Fluvius Halle Pajottenland', '07u44, 08u30') },
          { at: '10:20', state: 'restored', note: 'Halle-Zuid 150 kV back via 150 kV Dilbeek.', source: log(S2, 'Fluvius Halle Pajottenland', '10u20') },
        ],
      },
    ],
  },
  {
    id: 'S3',
    label: 'S3',
    title: 'Cyber incident and sabotage',
    date: '2027-02-25',
    start: '08:50',
    end: '16:30',
    initial: '12:00',
    assets: [
      ...(['150.87', '150.88'] as const).map((circuit): IncidentAsset => ({
        ref: { circuit, from: 'Zwijndrecht-Noord 150 kV', to: 'Zwijndrecht-Kanaal 150 kV' },
        changes: [
          { at: '10:52', state: 'out', note: '150.87, 150.88 and 150.89 out, Zwijndrecht-Kanaal de-energised. No reclosure (cables).', source: log(S3, 'Zwijndrecht intrusie', '10u52') },
          { at: '11:05', state: 'out', note: 'Intrusion confirmed by police: fence cut, tracks to the cable cellar.', source: log(S3, 'Zwijndrecht intrusie', '11u05') },
          { at: '14:30', state: 'underControl', note: 'Cable terminations cut. New terminations ordered, repair at least 1 week.', source: log(S3, 'Zwijndrecht intrusie', '12u20, 14u30') },
        ],
      })),
      {
        ref: { circuit: '150.89', from: 'Zwijndrecht-Noord 150 kV', to: 'Zwijndrecht-Kanaal 150 kV' },
        changes: [
          { at: '10:52', state: 'out', note: '150.87, 150.88 and 150.89 out, Zwijndrecht-Kanaal de-energised.', source: log(S3, 'Zwijndrecht intrusie', '10u52') },
          { at: '13:40', state: 'restored', note: '150.89 back in service, Zwijndrecht-Kanaal energised.', source: log(S3, 'Zwijndrecht intrusie', '13u40') },
          { at: '14:18', state: 'atRisk', note: '150.89 alone holds Zwijndrecht-Kanaal tonight (N-0).', source: `${S3}/teams/CCP_CCI.json 14:13, 14:18` },
        ],
      },
      ...(['150.1529', '150.1530'] as const).map((circuit): IncidentAsset => ({
        ref: { circuit, from: 'Quaregnon-Zoning 150 kV', to: 'Saint-Ghislain-Zoning 150 kV' },
        changes: [
          { at: '11:42', state: 'out', note: '150.1529 and 150.1530 tripped, reclosure failed. Metallised balloons on spans 4-5.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '11h42, 11h48') },
          { at: '11:52', state: 'out', note: 'Line LIVE from the Quaregnon side: do not touch the balloons.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '11h52'), label: 'NOT EARTHED' },
          { at: '12:30', state: 'out', note: 'Line isolated and earthed at both ends. Datacenter still on diesel.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '12h30'), label: 'EARTHED 12:30' },
          { at: '13:50', state: 'out', note: 'Balloons removed, earthing lifted.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '13h50') },
          circuit === '150.1529'
            ? { at: '14:20', state: 'restored', note: '150.1529 back in service.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '14h20') }
            : { at: '14:35', state: 'restored', note: '150.1530 back in service.', source: log(S3, 'SUD 150.1529-1530 NovaCloud', '14h35') },
        ],
      })),
      {
        ref: { circuit: '220.47', from: 'Seraing-Zoning 220 kV', to: 'Saint-Nicolas-Bois 220 kV' },
        changes: [
          { at: '13:07', state: 'out', note: '220.47 tripped, reclosure failed. Gunshots reported near Seraing.', source: log(S3, 'SUD Seraing 220 tirs', '13h05, 13h07') },
          { at: '15:40', state: 'underControl', note: '3 insulators broken by gunfire. Repair tomorrow 08:00, Liège loop OK.', source: log(S3, 'SUD Seraing 220 tirs', '13h40, 15h40') },
        ],
      },
      {
        ref: { station: 'Zwijndrecht-Kanaal 150 kV' },
        changes: [
          { at: '10:52', state: 'out', note: 'De-energised. Scheldechem (Seveso) and about 6,000 Fluvius customers without power.', source: log(S3, 'Zwijndrecht intrusie', '10u52, 10u55') },
          { at: '13:40', state: 'restored', note: 'Energised via 150.89. All 6,000 customers back at 13:52.', source: log(S3, 'Zwijndrecht intrusie', '13u40, 13u52') },
          { at: '14:18', state: 'atRisk', note: 'Fed by 150.89 alone tonight (N-0).', source: `${S3}/teams/CCP_CCI.json 14:13, 14:18` },
        ],
      },
    ],
  },
];
