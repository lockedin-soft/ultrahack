import { conflictsAt, known, openActions, phaseAt, SEVERITY, solved, type Crisis, type Incident } from '@/incident/model';

export function replayBrief(crisis: Crisis, now: number) {
  const incidents = crisis.incidents
    .flatMap((incident) => {
      const phase = phaseAt(incident.phases, now);
      return phase && !solved(incident, now) ? [{ incident, phase }] : [];
    })
    .sort((a, b) => SEVERITY[a.phase.state] - SEVERITY[b.phase.state] || a.incident.number - b.incident.number);

  const conflicts = new Set([crisis, ...crisis.incidents].flatMap(({ conflicts }) =>
    conflictsAt(conflicts, now).open.map(({ id }) => id)));
  const actions = new Map<string, { action: ReturnType<typeof openActions>[number]; incident?: Incident }>([
    ...openActions(crisis.actions, now).map((action) => [action.id, { action, incident: undefined }] as const),
    ...crisis.incidents.flatMap((incident) =>
      openActions(incident.actions, now).map((action) => [action.id, { action, incident }] as const)),
  ]);
  const changes = crisis.log.filter(({ at }) => known(at, now)).slice(-3).reverse();

  return {
    incidents: incidents.length,
    conflicts: conflicts.size,
    actions: [...actions.values()].sort((a, b) => a.action.at.localeCompare(b.action.at)),
    lead: incidents[0]?.incident.title,
    changes,
  };
}
