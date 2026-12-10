import { useCallback, useEffect, useRef, useState } from 'react';
import { storageKey } from '@/lib/storage-key';

const read = (key: string) => {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
};
const write = (key: string, value: number) => {
  try { window.localStorage.setItem(key, String(value)); } catch { /* storage blocked: the mark lasts until the page closes */ }
};

/**
 * The crisis-clock time the viewer last looked at a screen. Facts known after it are new.
 * It is saved when the screen closes or the tab is hidden; the first visit starts at the clock's time on opening,
 * so facts that arrive while the viewer watches show as new until they mark them seen.
 */
export function useLastSeen(name: string, now: number) {
  const key = storageKey(name);
  const nowRef = useRef(now);
  nowRef.current = now;
  const [seen, setSeen] = useState(() => read(key) ?? now);

  useEffect(() => {
    const save = () => { if (document.visibilityState === 'hidden') write(key, nowRef.current); };
    document.addEventListener('visibilitychange', save);
    return () => {
      document.removeEventListener('visibilitychange', save);
      write(key, nowRef.current);
    };
  }, [key]);

  const markSeen = useCallback(() => {
    setSeen(nowRef.current);
    write(key, nowRef.current);
  }, [key]);

  return { seen, markSeen };
}
