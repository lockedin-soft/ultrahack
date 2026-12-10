import { useEffect, useState } from 'react';
import type { IncidentSummary } from '../types';

/**
 * Where the dashboard gets its incidents. mock-source.ts implements it today;
 * a later api-source.ts will implement the same interface, so the components do not change.
 */
export interface IncidentSource {
  list(): Promise<IncidentSummary[]>;
}

export type IncidentsState = {
  status: 'loading' | 'ready' | 'error';
  data: IncidentSummary[];
  error?: Error;
};

const LOADING: IncidentsState = { status: 'loading', data: [] };

/** Loads the incidents from a source. Loads again when the source changes. */
export function useIncidents(source: IncidentSource): IncidentsState {
  const [state, setState] = useState<IncidentsState>(LOADING);

  useEffect(() => {
    let active = true;
    setState(LOADING);
    source.list().then(
      (data) => { if (active) setState({ status: 'ready', data }); },
      (err: unknown) => {
        if (active) setState({ status: 'error', data: [], error: err instanceof Error ? err : new Error(String(err)) });
      },
    );
    return () => { active = false; };
  }, [source]);

  return state;
}
