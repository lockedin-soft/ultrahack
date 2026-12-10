import { useCallback, useState } from 'react';
import { useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { clockOf, seconds } from '@/incident/model';
import { TimelineView } from '@/timeline/TimelineView';
import { ActivityFacts } from './activity-facts';
import { PLACEHOLDER } from './placeholder-data';
import { WINTER_STORM } from './winter-storm/crisis';
import { WINTER_STORM_FACTS } from './winter-storm/facts';

// Placeholder replay assembled from the bundled winter-storm exercise.
const start = seconds(WINTER_STORM.start);
const end = seconds(WINTER_STORM.end);
const defaultTime = seconds(WINTER_STORM.initial);
const reportTimes = [...new Map(WINTER_STORM_FACTS.flatMap(({ reports }) =>
  reports.map(({ id, at }) => [id, seconds(at)] as const))).values()];
const milestoneLabels: Record<string, string> = {
  '13:45': 'Code orange',
  '14:50': 'Offshore wind loss',
  '15:12': 'Arlon at N-0',
  '16:55': 'Federal response',
  '18:15': 'Peak margin restored',
  '19:46': 'Peak without shedding',
  '20:47': 'Shift handover',
};
const milestones = WINTER_STORM.phases.map(({ at, text }) => ({
  time: seconds(at), label: milestoneLabels[at] ?? text, detail: text,
}));
const speeds = [15, 30, 120];
const labels = {
  ...PLACEHOLDER.replay,
  title: 'Activity replay',
  restart: 'Replay from the start',
  end: 'Back to end',
  complete: 'End of recording',
  status: (time: string) => `Read-only replay at ${time}`,
  helpTitle: 'About replay',
  help: 'Press play or drag the white line to see earlier events. Back to end shows the last state.',
  jump: (time: string, text: string) => `Jump to ${time} ${text}`,
};

export function ActivityReplay() {
  const [time, setTime] = useState(defaultTime);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const stop = useCallback(() => setPlaying(false), []);
  useCrisisClock({ now: time, end, playing, speed: (speed * 60) as ClockSpeed, onChange: setTime, onStop: stop });

  return (
    <TimelineView eventTimes={reportTimes} milestones={milestones} start={start} end={end} time={time} tickInterval={1800} playing={playing}
      speed={speed} speeds={speeds} formatTime={clockOf} labels={labels} onSpeedChange={setSpeed}
      onSeek={(next) => { stop(); setTime(next); }}
      onRestart={() => { setTime(start); setPlaying(true); }}
      onTogglePlayback={() => {
        if (!playing && time >= end) setTime(start);
        setPlaying(!playing);
      }}>
      <ActivityFacts time={clockOf(time)} onOpen={stop} />
    </TimelineView>
  );
}
