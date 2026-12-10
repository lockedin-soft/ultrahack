/*
  The prototype's shared store for conflict resolutions. Events people add are kept in localStorage and every open tab of the app
  sees them (the browser's storage event), so two tabs acting as two people show the same review. The person a tab acts as is
  kept per tab in sessionStorage. A backend replaces both later; the events keep their shape.
*/
import { useCallback, useSyncExternalStore } from 'react';
import { storageKey } from '@/lib/storage-key';
import type { ResolutionDraft, ResolutionEvent } from './conflict-review';

const EVENTS_KEY = storageKey('axiom.resolutions.v1');
const ACTING_KEY = storageKey('axiom.acting-as');

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function readEvents(): ResolutionEvent[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(EVENTS_KEY) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
let events = readEvents();
let acting: string | undefined = (() => { try { return window.sessionStorage.getItem(ACTING_KEY) ?? undefined; } catch { return undefined; } })();

const save = () => { try { window.localStorage.setItem(EVENTS_KEY, JSON.stringify(events)); } catch { /* storage blocked: the events last until the page closes */ } };

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== EVENTS_KEY) return;
    events = readEvents();
    emit();
  });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };

/** Events people added in this browser, in the order they were added. */
export function useReviewEvents() {
  return useSyncExternalStore(subscribe, () => events);
}

export function addReviewEvent(draft: ResolutionDraft) {
  events = [...events, { ...draft, id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` } as ResolutionEvent];
  save();
  emit();
}

export function resetReviews() {
  events = [];
  save();
  emit();
}

/** The person this tab acts as. */
export function useActingAs(fallback: string) {
  const id = useSyncExternalStore(subscribe, () => acting) ?? fallback;
  const set = useCallback((next: string) => {
    acting = next;
    try { window.sessionStorage.setItem(ACTING_KEY, next); } catch { /* the choice lasts until the page closes */ }
    emit();
  }, []);
  return [id, set] as const;
}
