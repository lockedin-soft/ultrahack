/*
 * MOCK DATA SOURCE — the backend has no crisis room brief yet.
 * This is the only file that imports the fixture. Replace it with an api-source.ts that implements CrisisRoomSource.
 */
import type { CrisisRoomSource } from './source';
import { MOCK_BRIEF } from './mock-brief';

/** The illustrative brief of the design reference. */
export const mockCrisisRoomSource: CrisisRoomSource = {
  brief: () => Promise.resolve(MOCK_BRIEF),
};

/** Sources for checking the screen states: a load that never ends, and a load that fails. */
export const mockStateSources = {
  loading: { brief: () => new Promise(() => {}) },
  error: { brief: () => Promise.reject(new Error('The crisis room brief could not be loaded. Try again in a moment.')) },
} satisfies Record<string, CrisisRoomSource>;

/** The fixture source, or a state source by name (for example from #/crisis-room?mock=error). */
export function getMockSource(state?: string | null): CrisisRoomSource {
  return state && state in mockStateSources ? mockStateSources[state as keyof typeof mockStateSources] : mockCrisisRoomSource;
}
