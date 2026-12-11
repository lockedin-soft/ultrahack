/** Crisis rooms first, then the regional cells and the field, then partners. */
export const TEAM_ORDER = ['Main crisis room', 'CCP', 'CCI', 'CCC', 'CCNO', 'CC-Sud', 'NCC', 'SOC', 'Cyber cell', 'IT', 'Field North', 'Field South'];

export const TEAM_NAMES: Record<string, string> = {
  CM: 'Crisis management', CCP: 'Transmission', CCI: 'Infrastructure', CCC: 'Communication', CCNO: 'Regional cell North', 'CC-Sud': 'Regional cell South',
  NCC: 'National dispatching', SOC: 'Security operations', 'NCCN liaison': 'Federal crisis centre', DSO: 'Distribution operators',
};

const knownTeams = new Set([...TEAM_ORDER, ...Object.keys(TEAM_NAMES)]);

export function actionTeam(owner: string, rosterTeams: ReadonlySet<string>) {
  const name = owner.trim();
  return knownTeams.has(name) || rosterTeams.has(name) ? name : undefined;
}

export function teamLabel(team: string) {
  return Object.hasOwn(TEAM_NAMES, team) ? `${TEAM_NAMES[team]} (${team})` : team;
}
