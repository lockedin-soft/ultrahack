import { useEffect, useRef, useState } from 'react';
import { readWinterStormSnapshot, type FactSnapshot } from './winter-storm-facts';

type ReplayResult = { minute: number; snapshot: FactSnapshot | null };

export function useWinterStormFacts(date: string | undefined, minute: number, playing: boolean) {
  const latestMinute = useRef(minute);
  const [result, setResult] = useState<ReplayResult>();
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
          const snapshot = await readWinterStormSnapshot(scenarioDate, target, controller.signal);
          if (!controller.signal.aborted) setResult({ minute: target, snapshot });
        } catch {
          if (!controller.signal.aborted) setResult({ minute: target, snapshot: null });
        }
      }
      // Playback samples the latest playhead after each request. Seeking cancels the loop.
      if (playing && !controller.signal.aborted) timer = setTimeout(read, 250);
    }

    timer = setTimeout(read, playing ? 0 : 100);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [date, seekMinute, playing]);

  const displayed = date && result && (result.minute === minute || (playing && result.minute < minute))
    ? result : undefined;
  return { snapshot: displayed?.snapshot ?? undefined, failed: displayed?.snapshot === null };
}
