import { conflictsAt, known, openActions, phaseAt, SEVERITY, solved, type Crisis } from '@/incident/model';

export function replayBrief(crisis: Crisis, now: number) {
  const incidents = crisis.incidents
    .flatMap((incident) => {
      const phase = phaseAt(incident.phases, now);
      return phase && !solved(incident, now) ? [{ incident, phase }] : [];
    })
    .sort((a, b) => SEVERITY[a.phase.state] - SEVERITY[b.phase.state] || a.incident.number - b.incident.number);

  const conflicts = new Set([crisis, ...crisis.incidents].flatMap(({ conflicts }) =>
    conflictsAt(conflicts, now).open.map(({ id }) => id)));
  const actions = new Map([crisis, ...crisis.incidents].flatMap(({ actions }) =>
    openActions(actions, now).map((action) => [action.id, action] as const)));
  const changes = crisis.log.filter(({ at }) => known(at, now)).slice(-3).reverse();

  return {
    incidents: incidents.length,
    conflicts: conflicts.size,
    actions: [...actions.values()].sort((a, b) => a.at.localeCompare(b.at)),
    lead: incidents[0]?.incident.title,
    changes,
  };
}
