import type { IncidentSummary, IncidentViewDef } from './types';

const time = (iso?: string) => (iso ? Date.parse(iso) : 0);

/** Most severe first (L3 before L1), then the latest start first. */
export const byLevelThenStartDesc = (a: IncidentSummary, b: IncidentSummary) =>
  b.level - a.level || time(b.startedAt) - time(a.startedAt);

/** The latest resolved first. */
export const byResolvedDesc = (a: IncidentSummary, b: IncidentSummary) =>
  time(b.resolvedAt) - time(a.resolvedAt);

/**
 * The tabs of the dashboard, in order.
 * Add, remove or reorder a tab here only; the components read this list.
 */
export const INCIDENT_VIEWS: IncidentViewDef[] = [
  {
    id: 'ongoing',
    label: 'Ongoing',
    filter: (i) => i.status === 'ongoing',
    sort: byLevelThenStartDesc,
    emptyTitle: 'No ongoing incidents',
    emptyDescription: 'New incidents appear here.',
  },
  {
    id: 'historical',
    label: 'Historical',
    filter: (i) => i.status === 'resolved',
    sort: byResolvedDesc,
    timeFormat: 'date-time',
    emptyTitle: 'No resolved incidents',
    emptyDescription: 'Resolved incidents appear here.',
  },
];
