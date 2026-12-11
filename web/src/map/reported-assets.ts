import type { GridData } from './grid-adapter';
import type { ReportedFact } from './winter-storm-facts';

type ReportedStatus = { state: 'out' | 'atRisk' | 'normal' | 'planned' | 'underControl'; label: string };
export type ReportedAsset = ReportedStatus & { observedAt: string };

export const reportedStatuses = new Map<string, ReportedStatus>([
  ['out_of_service', { state: 'out', label: 'Out of service' }],
  ['restricted', { state: 'atRisk', label: 'Restricted' }],
  ['in_service', { state: 'normal', label: 'In service' }],
  ['isolated', { state: 'underControl', label: 'Isolated' }],
  ['earthed_at_both_ends', { state: 'underControl', label: 'Earthed at both ends' }],
  ['in_maintenance', { state: 'planned', label: 'Planned maintenance' }],
]);

export function gridSubjects({ stations, connections }: GridData) {
  return new Map<string, { id: string; label: string; location?: string; region?: string }>([
    ...stations.map(({ subjectRef, id, label, municipality, region }) => [subjectRef, { id, label, location: municipality ?? label, region }] as const),
    ...connections.map(({ id, circuit, fromName, toName }) => [`circuit:${id}`, {
      id, label: circuit ?? id, location: [fromName, toName].filter(Boolean).join(' – ') || undefined,
    }] as const),
  ]);
}

export function reportedAssets(facts: readonly ReportedFact[], subjects: ReturnType<typeof gridSubjects>) {
  const assets = new Map<string, ReportedAsset>();
  for (const { subject_id, property, value, observed_at } of facts) {
    if (!['operating_status', 'isolation_status', 'maintenance_status'].includes(property) || typeof value !== 'string') continue;
    const subject = subjects.get(subject_id);
    const status = reportedStatuses.get(value);
    if (!subject || !status) continue;
    const previous = assets.get(subject.id);
    if (!previous || Date.parse(observed_at) > Date.parse(previous.observedAt) ||
      (observed_at === previous.observedAt && property !== 'operating_status')) {
      assets.set(subject.id, { ...status, observedAt: observed_at });
    }
  }
  // A renewed outage report can coexist with an isolation that is still active.
  for (const { subject_id, property, value, observed_at } of facts) {
    if (property !== 'isolation_status' || typeof value !== 'string') continue;
    const subject = subjects.get(subject_id);
    const status = reportedStatuses.get(value);
    if (subject && status?.state === 'underControl' && assets.get(subject.id)?.state === 'out') {
      assets.set(subject.id, { ...status, observedAt: observed_at });
    }
  }
  return assets;
}
