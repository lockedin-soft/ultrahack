import { createContext, useContext } from 'react';
import type { ResolutionEvent, Reviewer } from './conflict-review';
import type { Crisis } from './model';

/** What every screen needs to show and resolve conflicts: the events, who is acting, and how to open a conflict. */
export type ReviewContextValue = {
  crisis: Crisis;
  events: readonly ResolutionEvent[];
  people: ReadonlyMap<string, Reviewer>;
  /** People who can be picked as the person acting, the room leads first. */
  roster: readonly Reviewer[];
  now: number;
  actingAs: string;
  setActingAs: (id: string) => void;
  openConflict: (id: string) => void;
};

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReviews() {
  const value = useContext(ReviewContext);
  if (!value) throw new Error('useReviews needs a ReviewContext provider');
  return value;
}

/** Initials for a person chip: titles such as "Lt." are skipped. */
export const initialsOf = (name: string) => name.replace(/^(Lt\.|Cpt\.|Insp\.)\s+/, '').split(/[\s-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
