import { useCallback, useEffect, useRef, useState } from 'react';
import { readWinterStormSnapshot } from './winter-storm-facts';

export function useReplaySnapshot<T>(date: string | undefined, minute: number, playing: boolean,
                                      readSnapshot: (date: string, minute: number, signal: AbortSignal) => Promise<T>) {
  const latestMinute = useRef(minute);
  const [result, setResult] = useState<{ date: string; minute: number; snapshot: T | null }>();
  const seekMinute = playing ? undefined : minute;

  useEffect(() => { latestMinute.current = minute; }, [minute]);

  useEffect(() => {
    if (!date) return;
    const scenarioDate = date;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let requestedMinute: number | undefined;

    async function read() {
      const target = seekMinute ?? latestMinute.current;
      if (target !== requestedMinute) {
        requestedMinute = target;
        try {
          const snapshot = await readSnapshot(scenarioDate, target, controller.signal);
          if (!controller.signal.aborted) setResult({ date: scenarioDate, minute: target, snapshot });
        } catch {
          if (!controller.signal.aborted) setResult({ date: scenarioDate, minute: target, snapshot: null });
        }
      }
      // Playback samples the latest playhead after each request. Seeking cancels the loop.
      if (playing && !controller.signal.aborted) timer = setTimeout(read, 250);
    }

    timer = setTimeout(read, playing ? 0 : 100);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [date, seekMinute, playing, readSnapshot]);

  const displayed = result?.date === date && result && (result.minute === minute || (playing && result.minute < minute))
    ? result : undefined;
  return { snapshot: displayed?.snapshot ?? undefined, failed: displayed?.snapshot === null };
}

export function useWinterStormFacts(date: string | undefined, minute: number, playing: boolean, includePress = false) {
  const read = useCallback((day: string, time: number, signal: AbortSignal) =>
    readWinterStormSnapshot(day, time, signal, includePress), [includePress]);
  return useReplaySnapshot(date, minute, playing, read);
}
