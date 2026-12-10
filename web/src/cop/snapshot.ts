import { MESSAGES } from '@/app/winter-storm/sources';
import { conflictsAt, figureAt, known, latest, openActions, type Crisis } from '@/incident/model';
import type { StateChange } from '@/map/incident-timeline';
import { minutes, type GridData } from '@/map/grid-adapter';

export type WallState = 'Out' | 'N-0' | 'Earthed' | 'At risk' | 'Restored' | 'Planned';

function wallState({ state, label, note }: StateChange): WallState {
  if (label?.startsWith('EARTHED')) return 'Earthed';
  if (state === 'atRisk') return /N-0|single 380 kV circuit/.test(note) ? 'N-0' : 'At risk';
  if (state === 'restored') return 'Restored';
  if (state === 'planned') return 'Planned';
  return 'Out';
}

const priority: Record<WallState, number> = { Out: 0, Earthed: 1, 'N-0': 2, 'At risk': 3, Planned: 4, Restored: 5 };

// Asset ownership and restoration estimates from the corresponding S1 logging
// tabs and ACTIES. Crew arrival and inspection times are separate from ETAs.
const assetReports: Record<string, { owner: string; eta?: { at: string; value: string } }> = {
  '380.141': { owner: 'CCNO', eta: { at: '20:40', value: 'Next day' } },
  '380.345': { owner: 'CC-Sud' },
  '380.346': { owner: 'CC-Sud' },
  '220.135': { owner: 'CC-Sud', eta: { at: '20:10', value: 'At least 1 day' } },
  '220.142': { owner: 'CC-Sud' },
  '220.143': { owner: 'CC-Sud', eta: { at: '18:12', value: 'At least 24 h' } },
  '220.149': { owner: 'CC-Sud' },
  '220.150': { owner: 'CC-Sud' },
  '150.157': { owner: 'CCNO', eta: { at: '19:10', value: 'Next day 07:00' } },
  '150.158': { owner: 'CCNO' },
  'Balen-Noord 150 kV': { owner: 'CCNO' },
  'Bastogne 220 kV': { owner: 'CC-Sud' },
  'Herstal-Zoning 150 kV': { owner: 'CC-Sud' },
};

export function wallAssets(grid: GridData, scenarioId: string, now: number) {
  return (grid.scenarios.find(({ id }) => id === scenarioId)?.assets ?? []).flatMap((asset) => {
    const change = latest(asset.changes, now);
    if (!change) return [];
    const label = asset.kind === 'line' ? asset.name.split(' ')[0] : asset.name;
    const state = wallState(change);
    const report = assetReports[label];
    return [{
      id: asset.id, label, state, owner: report?.owner,
      eta: state === 'Restored' ? 'Back ' + change.at : report?.eta && known(report.eta.at, now) ? report.eta.value : undefined,
    }];
  }).sort((a, b) => priority[a.state] - priority[b.state] || a.label.localeCompare(b.label, 'en', { numeric: true }));
}

export type WallAsset = ReturnType<typeof wallAssets>[number];

const briefings = [
  { at: '14:02', scheduled: '15:30' },
  { at: '15:32', scheduled: '16:30' },
  { at: '16:55', scheduled: '17:00' },
  { at: '17:02', scheduled: '18:00' },
]; // Main-room transcript announcements and Teams General at 16:55.

const load = [
  { at: '14:00', value: '12.1 GW', detail: '14:00 reading' },
  { at: '18:36', value: '13.4 GW', detail: '18:30 reading' },
]; // 14:00 main-room briefing and CCP evening-peak log.

export function wallSnapshot(crisis: Crisis, now: number) {
  const peak = crisis.incidents.find(({ id }) => id === 'peak');
  const figure = (label: string) => [...crisis.figures, ...(peak?.figures ?? [])].find((item) => item.label === label);
  const read = (label: string) => {
    const item = figure(label);
    return item && figureAt(item, now);
  };
  const loadReading = latest(load, now);
  const margin = read('Margin at the peak');
  const dr = peak?.site.groups.flatMap(({ nodes }) => nodes).find(({ id }) => id === 'dr');
  const briefing = latest(briefings, now);
  const handover = crisis.actions.find(({ due }) => due === '21:00');
  const conflicts = conflictsAt([...crisis.conflicts, ...crisis.incidents.flatMap(({ conflicts }) => conflicts)], now);
  const corrected = conflicts.settled.filter(({ resolution }) => resolution);
  const actions = openActions([...crisis.actions, ...crisis.incidents.flatMap(({ actions }) => actions)], now);
  const comms = crisis.external.filter(({ at, status }) => known(at, now) && status === 'sent');
  const press = MESSAGES.filter(({ time, kind }) => kind === 'press' && known(time, now)).sort((a, b) => minutes(a.time) - minutes(b.time));
  return {
    kpis: [
      { label: 'Load vs forecast peak', value: loadReading?.value, detail: [loadReading?.detail, known('13:58', now) && '13.9 GW peak forecast'].filter(Boolean).join(' · ') },
      { label: 'Peak margin', value: margin, warning: margin?.startsWith('−') },
      { label: 'Imports', value: read('Imports') },
      { label: 'Demand response', value: dr && latest(dr.states, now)?.status },
      { label: 'Generation gap', value: read('Offshore lost'), detail: 'Offshore generation lost' },
    ],
    briefing: briefing && !known(briefing.scheduled, now) ? briefing.scheduled : undefined,
    handover: handover?.due && known(handover.at, now) && !known(handover.due, now) ? handover.due : undefined,
    timeline: crisis.phases.filter(({ at }) => known(at, now)).slice(-3).reverse(),
    decision: read('Load shedding'),
    actions: actions.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3),
    comms: comms.at(-1),
    press: press.at(-1),
    corrections: corrected.sort((a, b) => (b.resolvedAt ?? '').localeCompare(a.resolvedAt ?? '')).slice(0, 2),
    openCorrections: conflicts.open.length,
  };
}
