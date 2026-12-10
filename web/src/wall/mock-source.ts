import { projectGridPoint, type IncidentMapData, type Point } from '@/incident/incident-map';
import { clock, minutes, type GridData } from '@/map/grid-adapter';
import { s1 } from './fixtures/syn-2027-s1';
import type { Attention, Evidence, Figure, Incident, Outdated, State, WaitReport, WallSource } from './model';

declare const __BELGIUM_MAP_DATA__: GridData;
declare const __BELGIUM_MAP_BOUNDARIES__: Point[][];
const boundaries = __BELGIUM_MAP_BOUNDARIES__.map((border) => border.map(projectGridPoint));

const severity: Record<State, number> = { Out: 0, Earthed: 1, 'N-0': 2, Degraded: 3, Restored: 4 };
const isOut = (state: State) => state === 'Out' || state === 'Earthed';
const grid = __BELGIUM_MAP_DATA__;
const projectedCircuits = grid.connections.map(({ coordinates, ...line }) => ({
  ...line, points: coordinates.map(projectGridPoint),
}));

function mapAt(assets: Map<string, State>): IncidentMapData {
  const lines: IncidentMapData['lines'][number][] = [];
  const background: IncidentMapData['background'][number][] = [];

  for (const { id, circuit, voltage, points } of projectedCircuits) {
    const state = circuit && assets.get(circuit);
    if (!state || state === 'Restored') {
      if (voltage >= 150) background.push(points);
      continue;
    }
    const label = `${circuit} · ${state}`;
    lines.push({ id, label, points, state: isOut(state) ? 'out' : 'atRisk', note: label });
  }

  return {
    lines,
    background, boundaries,
    focus: [0, 10, 270, 230],
    stations: grid.stations.flatMap(({ id, label, position }): IncidentMapData['stations'][number][] => {
      const state = assets.get(label);
      return state && state !== 'Restored'
        ? [{ id, label: `${label} · ${state}`, point: projectGridPoint(position), state: isOut(state) ? 'out' : 'atRisk', note: state }]
        : [];
    }),
  };
}

export const mockWallSource: WallSource = {
  async snapshot(seconds) {
    const { scenario } = s1;
    const now = clock(Math.min(minutes(scenario.end), Math.max(minutes(scenario.start), Math.floor(seconds / 60))));
    const known = (entry: Evidence<unknown>) => entry.at <= now;
    const latest = <T>(entries: Evidence<T>[]) => entries.reduceRight<Evidence<T> | undefined>(
      (result, entry) => result ?? (known(entry) ? entry : undefined), undefined,
    );

    const incidents = s1.incidents.flatMap(({ id, name, started, states, phases }): Incident[] => {
      const state = latest(states);
      const phase = latest(phases);
      return state && phase ? [{ id, name, since: started, phase, stateAt: state.at, ...state.value }] : [];
    }).sort((a, b) => severity[a.state] - severity[b.state] || a.since.localeCompare(b.since));

    const attention: Attention[] = [];
    const recentWaits: WaitReport[] = [];
    for (const { request, trigger, informed, accepted } of s1.waits) {
      if (!known(request)) continue;
      if (!known(informed)) {
        const { text, party, asset } = request.value;
        const textAtNow = known(trigger) ? `${party} · ${asset} · ${trigger.value}, update due` : text;
        attention.push({ ...request, value: { text: textAtNow, group: 'Waiting on us' } });
      } else if (minutes(now) - minutes(informed.at) <= 15) {
        const { party, asset } = request.value;
        const result = accepted && known(accepted) ? 'Acknowledged' : informed.value;
        recentWaits.push({ ...informed, value: {
          text: `${party} · ${asset} · ${result} · ${minutes(informed.at) - minutes(trigger.at)} min after ${trigger.value.toLowerCase()}`,
          since: request.at,
        } });
      }
    }
    if (known(s1.conflict)) attention.push({ ...s1.conflict, value: { group: 'Conflicts', text: s1.conflict.value } });
    for (const action of s1.actions) {
      const { who, status, text } = action.value;
      const update = s1.actionUpdates[action.at];
      if (!known(action) || (update && known(update))) continue;
      if (status.startsWith('closed') && (!status.startsWith('closed ') || status.slice(7) <= now)) continue;
      const statusLabel = { open: 'Open', 'en cours': 'In progress', ongoing: 'In progress', prepared: 'Prepared' }[status] ?? 'Open';
      attention.push({ ...action, value: { group: 'Open actions', text, owner: who, status: statusLabel } });
    }

    const outdated = s1.disclosures.flatMap((entry): Outdated[] => {
      const { issue, recipient, wrong } = entry.value;
      const correction = s1.corrections[issue];
      if (!known(entry) || (issue !== 'offshore' && known(correction))) return [];
      const subject = { offshore: 'Offshore loss', kempen: 'Kempen customers', tranches: 'Tranches 7 & 8' }[issue];
      const fact = s1.facts[issue];
      const note = issue === 'offshore' && known(correction)
        ? (known(s1.corrections.handover) ? s1.corrections.handover.value : correction.value) : undefined;
      return [{ ...entry, value: { subject, recipient, wrong, right: known(fact) ? fact.value : undefined, note } }];
    });

    const assets = new Map<string, State>();
    for (const { id, lineIds, station, states } of s1.incidents) {
      const state = latest(states)?.value.state;
      if (!state) continue;
      for (const line of lineIds) assets.set(line, state);
      if (station || !lineIds.length) assets.set(station ?? id, state);
    }
    for (const [asset, history] of Object.entries(s1.assetOverrides)) {
      assets.delete(asset);
      const entry = latest(history);
      if (entry) assets.set(asset, entry.value);
    }
    const out = [...assets.values()].filter(isOut).length;

    return {
      scenario, now, incidents, attention, recentWaits, outdated, map: mapAt(assets),
      figures: {
        load: latest(s1.figures.load)?.value,
        margin: latest(s1.figures.margin)?.value,
        offshore: latest<Figure>(s1.figures.offshore)?.value,
        imports: latest<Figure>(s1.figures.imports)?.value,
        shedding: latest(s1.figures.shedding)?.value,
        assets: { amount: String(out), detail: 'Incident board' },
        attention: { amount: String(attention.length), detail: 'Waiting, actions and conflicts' },
      },
      weather: Object.fromEntries(Object.entries(s1.weather).map(([area, entries]) => [area, latest(entries)])),
      warning: known(s1.warning) ? s1.warning : undefined,
      weatherBulletin: known(s1.weatherBulletin) && now < '17:47' ? s1.weatherBulletin : undefined,
      messages: s1.messages.filter(known).slice(0, 12),
      milestones: s1.milestones.filter(known),
      next: s1.milestones.find((entry) => !known(entry)),
    };
  },
};
