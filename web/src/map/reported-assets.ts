import type { GridData } from './grid-adapter';
import type { ReportedFact } from './winter-storm-facts';

type ReportedStatus = { state: 'out' | 'atRisk' | 'normal'; label: string };
export type ReportedAsset = ReportedStatus & { observedAt: string };

export const reportedStatuses = new Map<string, ReportedStatus>([
  ['out_of_service', { state: 'out', label: 'Out of service' }],
  ['restricted', { state: 'atRisk', label: 'Restricted' }],
  ['in_service', { state: 'normal', label: 'In service' }],
]);

export function gridSubjects({ stations, connections }: GridData) {
  return new Map([
    ...stations.map(({ subjectRef, id, label }) => [subjectRef, { id, label }] as const),
    ...connections.map(({ id, circuit }) => [`circuit:${id}`, { id, label: circuit ?? id }] as const),
  ]);
}

export function reportedAssets(facts: readonly ReportedFact[], subjects: ReturnType<typeof gridSubjects>) {
  const assets = new Map<string, ReportedAsset>();
  for (const { subject_id, property, value, observed_at } of facts) {
    if (property !== 'operating_status' || typeof value !== 'string') continue;
    const subject = subjects.get(subject_id);
    const status = reportedStatuses.get(value);
    if (subject && status) assets.set(subject.id, { ...status, observedAt: observed_at });
  }
  return assets;
}
