/*
 * MOCK DATA SOURCE — the backend has no incident list yet (see LOCK-48, "Backend gap").
 * This is the only file that imports the fixture. Replace it with an api-source.ts that implements IncidentSource.
 */
import type { IncidentSource } from './source';
import { MOCK_INCIDENTS } from './mock-incidents';

/** Every incident of the exercise fixture. */
export const mockIncidentSource: IncidentSource = {
  list: () => Promise.resolve(MOCK_INCIDENTS),
};

/** Sources for checking the dashboard states: no incidents, a load that never ends, and a load that fails. */
export const mockStateSources = {
  empty: { list: () => Promise.resolve([]) },
  loading: { list: () => new Promise(() => {}) },
  error: { list: () => Promise.reject(new Error('The incident list could not be loaded. Try again in a moment.')) },
} satisfies Record<string, IncidentSource>;

export type MockState = keyof typeof mockStateSources;

/** The fixture source, or a state source by name (for example from #/incidents?mock=empty). */
export function getMockSource(state?: string | null): IncidentSource {
  return state && state in mockStateSources ? mockStateSources[state as MockState] : mockIncidentSource;
}
