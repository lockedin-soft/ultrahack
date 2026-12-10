import type { Incident } from '@/incident/model';
import { reportTime } from '@/map/winter-storm-facts';

type SourceIncident = {
  id: string;
  title: string;
  number: number;
  kind: Incident['kind'];
  region: Incident['region'];
  location: string;
  asset_ids: string[];
  phases: { at: string; text: string; status: string | null }[];
  solved_at: string | null;
};

export async function readS1Incidents(signal: AbortSignal): Promise<SourceIncident[]> {
  const response = await fetch('/api/workspace/scenarios/SYN-2027-S1/incidents', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) throw new Error('Incidents unavailable');
  const body = await response.json();
  if (body.scenario_id !== 'SYN-2027-S1' || !Array.isArray(body.incidents)) {
    throw new Error('Unexpected incident response');
  }
  return body.incidents;
}

export function sourceIncidentViews(sources: readonly SourceIncident[], existing: readonly Incident[]): Incident[] {
  const detailsBySheet = new Map(existing.map((incident) => [incident.tab, incident]));
  return sources.map((source) => {
    const details = detailsBySheet.get(source.title);
    return {
      id: source.id,
      tab: source.title,
      title: source.title,
      number: source.number,
      kind: source.kind,
      region: source.region,
      location: source.location,
      description: source.phases[0].text,
      mapAssets: source.asset_ids,
      phases: source.phases.map(({ at, text, status }) => ({
        at: reportTime(at),
        text,
        // A workbook row status does not establish a grid operating state or incident closure.
        state: 'unknown',
        label: status === 'open' ? 'Open' : 'Logged update',
      })),
      solvedAt: source.solved_at ? reportTime(source.solved_at) : undefined,
      // These views still use the existing replay content for now.
      figures: details?.figures ?? [],
      actions: details?.actions ?? [],
      people: details?.people ?? [],
      site: details?.site ?? { title: source.title, groups: [], links: [] },
      log: [],
      conflicts: [],
    };
  });
}
