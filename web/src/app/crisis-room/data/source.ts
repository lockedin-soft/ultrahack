import { useEffect, useState } from 'react';
import type { CrisisRoomBrief } from '../types';

/**
 * Where the crisis room gets its brief. mock-source.ts implements it today;
 * a later api-source.ts will implement the same interface, so the components do not change.
 */
export interface CrisisRoomSource {
  brief(): Promise<CrisisRoomBrief>;
}

export type CrisisRoomState =
  | { status: 'loading' }
  | { status: 'ready'; brief: CrisisRoomBrief }
  | { status: 'error'; error: Error };

/** Loads the brief from a source. Loads again when the source changes. */
export function useCrisisRoom(source: CrisisRoomSource): CrisisRoomState {
  const [state, setState] = useState<CrisisRoomState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    source.brief().then(
      (brief) => { if (active) setState({ status: 'ready', brief }); },
      (err: unknown) => {
        if (active) setState({ status: 'error', error: err instanceof Error ? err : new Error(String(err)) });
      },
    );
    return () => { active = false; };
  }, [source]);

  return state;
}
