import { createContext, useContext } from 'react';
import type { Crisis } from './model';

/** The selected replay scope and conflict evidence. */
export type ReviewContextValue = {
  crisis: Crisis;
  now: number;
  openConflict: (id: string) => void;
};

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReviews() {
  const value = useContext(ReviewContext);
  if (!value) throw new Error('useReviews needs a ReviewContext provider');
  return value;
}
