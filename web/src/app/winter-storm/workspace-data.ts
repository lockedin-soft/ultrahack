import type { Crisis, Figure, Incident, IncidentAction, LogEntry, Phase } from '@/incident/model';
import { reportedStatuses, type gridSubjects, type ReportedAsset } from '@/map/reported-assets';
import { reportTime, type FactSnapshot, type ReportedFact } from '@/map/winter-storm-facts';
import type { BackendIncident, IncidentSnapshot, WorkbookAction } from './incident-api';
import { replaySourceKind } from './citations';
import { winterStorm } from './replay';

export function withIncidentAssetStatuses(assets: ReadonlyMap<string, ReportedAsset>,
                                          snapshot: IncidentSnapshot | undefined, subjects: ReturnType<typeof gridSubjects>,
                                          validAt?: string) {
  const statuses = new Map(assets);
  const cutoff = validAt ? Date.parse(validAt) : Infinity;
  for (const incident of snapshot?.incidents ?? []) {
    if (incident.closed_at && Date.parse(incident.closed_at) <= cutoff) continue;
    for (const report of incident.reports) {
      if (Date.parse(report.available_at) > cutoff) continue;
      const value = report.action === 'impact'
        ? report.kind === 'restriction' ? 'restricted' : 'out_of_service'
        : report.restores_supply || report.kind === 'restriction_lifted' ? 'in_service'
          : report.kind === 'earthed_at_both_ends' ? 'earthed_at_both_ends' : undefined;
      const status = value && reportedStatuses.get(value);
      if (!status) continue;
      const observedAt = report.occurred_at ?? report.available_at;
      for (const subject of report.subjects) {
        const asset = subjects.get(subject);
        if (!asset) continue;
        const fact = assets.get(asset.id);
        const replacesOutage = value === 'earthed_at_both_ends' && fact?.state === 'out';
        if (fact && !replacesOutage) continue;
        // A circuit outage doesn't establish an outage at its terminal stations.
        if (value === 'out_of_service' && !subject.startsWith('circuit:') && !report.outage_stations.includes(subject)) continue;
        const previous = statuses.get(asset.id);
        if (!previous || Date.parse(observedAt) > Date.parse(previous.observedAt)
            || (replacesOutage && previous.state === 'out')) {
          statuses.set(asset.id, { ...status, observedAt });
        }
      }
    }
  }
  return statuses;
}

function action(item: WorkbookAction): IncidentAction {
  return {
    id: item.id, at: reportTime(item.recorded_at), title: item.title, scope: item.scope,
    owner: item.owner ?? 'Owner not recorded',
    status: item.reported_status === 'in_progress' ? 'in-progress' : item.reported_status ?? 'unknown',
    closedAt: item.closed_at ? reportTime(item.closed_at) : undefined,
    detail: item.scope === 'unassigned' ? 'Incident link unconfirmed' : undefined,
    logged: item.reported_status_text ?? undefined,
  };
}

function incident(item: BackendIncident, number: number, subjects: ReturnType<typeof gridSubjects>): Incident {
  const locations = new Set(item.subjects.flatMap((id) => {
    const asset = subjects.get(id);
    return asset?.location ? [asset.location] : [];
  }));
  const regions = new Set(item.subjects.flatMap((id) => {
    const region = subjects.get(id)?.region;
    return region ? [region] : [];
  }));
  const trigger = item.trigger;
  const start = reportTime(trigger.available_at);
  const phases = item.phase_markers.map((phase): Phase => ({
    at: reportTime(phase.available_at), state: phase.state === 'at_risk' ? 'atRisk' : phase.state, text: phase.text,
  })).sort((a, b) => a.at.localeCompare(b.at));
  if (!phases.length) phases.push({ at: start, state: 'unknown', text: trigger.evidence.quote });
  const actorTeams = new Map((item.people ?? []).map(({ id, team }) => [id, team?.trim() || undefined]));
  const log = new Map<string, LogEntry>();
  for (const { id, available_at, actor, evidence } of item.reports) {
    const key = evidence.record_id ?? id;
    const at = reportTime(available_at);
    log.set(key, {
      id: key, at, title: evidence.quote.replaceAll('\t', ' · '),
      source: actor.replace(/^(?:contact|workbook):/, '') || evidence.locator,
      citation: { label: evidence.path.split('/').at(-1) ?? 'Incident report', at, path: evidence.path,
        locator: evidence.locator, recordId: evidence.record_id ?? undefined, quote: evidence.quote },
      sender: actor.startsWith('contact:') ? actor.slice(8) : undefined,
      team: actor.startsWith('workbook:') ? actor.slice(9).trim() || undefined : actorTeams.get(actor),
      kind: replaySourceKind(evidence.path) ?? 'log',
    });
  }
  const people = (item.people ?? []).flatMap((person) => person.name ? [{
    id: person.id, name: person.name, role: person.role ?? '', team: person.team?.trim() || 'Team not recorded',
    organisation: person.organisation ?? '', onSite: person.on_site, firstAt: reportTime(person.first_seen_at),
    assignment: person.assignments?.at(-1)?.text,
  }] : []);
  const site = item.site ? {
    ...item.site,
    groups: item.site.groups.map((group) => ({
      ...group,
      nodes: group.nodes.map((node) => ({
        ...node, states: node.states.map((state) => ({ ...state, at: reportTime(state.available_at) }))
          .sort((a, b) => a.at.localeCompare(b.at)),
      })),
    })),
  } : null;
  return {
    id: item.id, number, title: item.title, location: [...locations].join(' · ') || undefined,
    description: trigger.evidence.quote.replaceAll('\t', ' · '),
    tab: trigger.evidence.locator.match(/^'(.+)'!/)?.[1],
    region: regions.size === 1 ? regions.has('Wallonia') ? 'South' : regions.has('Flanders') ? 'North' : undefined : undefined,
    kind: item.subjects.some((id) => id.startsWith('circuit:')) ? 'line' :
      item.subjects.some((id) => id.startsWith('station:')) ? 'substation' : 'system',
    phases, solvedAt: item.closed_at ? reportTime(item.closed_at) : undefined,
    mapAssets: item.subjects.flatMap((id) => {
      const asset = subjects.get(id);
      return asset ? [asset.id] : [];
    }),
    figures: [], log: [...log.values()], actions: (item.actions ?? []).map(action), conflicts: [], people, site,
  };
}

const numberText = new Intl.NumberFormat('en-GB');
const count = (fact: ReportedFact) => `${fact.approximate ? '≈ ' : ''}${numberText.format(Number(fact.value))}`;

function figures(snapshot: FactSnapshot | undefined): Figure[] {
  const facts = snapshot?.facts ?? [];
  const definitions = [
    { key: 'customers_without_power', label: 'Customers without power', format: count },
    { key: 'offshore_lost_mw', label: 'Offshore lost', format: (fact: ReportedFact) => `${count(fact)} MW` },
    { key: 'imports_mw', label: 'Imports', format: (fact: ReportedFact) => `${count(fact)} MW` },
    { key: 'load_shedding', label: 'Load shedding', format: (fact: ReportedFact) => String(fact.value).replaceAll('_', ' ') },
  ];
  return definitions.map(({ key, label, format }) => {
    const fact = facts.find((item) => item.property === key && item.scope === 'crisis' && item.value !== null);
    const regional = key === 'customers_without_power' && !fact
      ? facts.filter((item) => item.property === key && item.scope === 'service_area' && item.scope_label && typeof item.value === 'number')
        .map((item) => `${item.scope_label} ${count(item)}`).join(' · ')
      : '';
    return { label, points: fact ? [{ at: reportTime(fact.source_available_at ?? fact.observed_at), value: format(fact) }] : [],
      note: regional || undefined };
  });
}

export function workspaceData(snapshot: IncidentSnapshot | undefined, facts: FactSnapshot | undefined,
                              subjects: ReturnType<typeof gridSubjects>): Crisis {
  const ordered = [...snapshot?.incidents ?? []].sort((a, b) =>
    a.trigger.available_at.localeCompare(b.trigger.available_at) || a.id.localeCompare(b.id));
  const incidents = ordered.map((item, index) => incident(item, index + 1, subjects));
  return {
    ...winterStorm, scenarioId: winterStorm.id,
    incidents, figures: figures(facts), conflicts: [], log: [],
    actions: [...snapshot?.crisis_actions ?? [], ...snapshot?.unassigned_actions ?? []].map(action),
    external: (facts?.press ?? []).map(({ at, ...press }) => ({ ...press, at: reportTime(at) }))
      .sort((a, b) => a.at.localeCompare(b.at)),
  };
}
