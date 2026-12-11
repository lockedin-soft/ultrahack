/*
 * MOCK DATA SOURCE — the backend has no crisis room brief yet.
 * This is the only file that imports the fixture. Replace it with an api-source.ts that implements CrisisRoomSource.
 */
import type { CrisisRoomSource } from './source';
import { MOCK_BRIEF } from './mock-brief';
import type { CrisisRoomBrief } from '../types';

/** The brief with every list empty: no locations, priorities or changes. */
const EMPTY_BRIEF: CrisisRoomBrief = {
  ...MOCK_BRIEF,
  headline: 'No interruption reported',
  summary: 'The grid runs normally.',
  metrics: { incidents: 0, 'assets-out': 0, conflicts: 0, actions: 0 },
  locations: [],
  schematic: { ...MOCK_BRIEF.schematic, nodes: [] },
  priorities: [],
  changes: [],
};

/** The illustrative brief of the design reference. */
export const mockCrisisRoomSource: CrisisRoomSource = {
  brief: () => Promise.resolve(MOCK_BRIEF),
};

/** Sources for checking the screen states: nothing reported, a load that never ends, and a load that fails. */
export const mockStateSources = {
  empty: { brief: () => Promise.resolve(EMPTY_BRIEF) },
  loading: { brief: () => new Promise(() => {}) },
  error: { brief: () => Promise.reject(new Error('The crisis room brief could not be loaded. Try again in a moment.')) },
} satisfies Record<string, CrisisRoomSource>;

/** The fixture source, or a state source by name (for example from #/crisis-room?mock=error). */
export function getMockSource(state?: string | null): CrisisRoomSource {
  return state && state in mockStateSources ? mockStateSources[state as keyof typeof mockStateSources] : mockCrisisRoomSource;
}
