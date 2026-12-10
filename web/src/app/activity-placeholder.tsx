import { useCallback, useState } from 'react';
import { useCrisisClock, type ClockSpeed } from '@/incident/CrisisClock';
import { SOURCE_ICON } from '@/incident/TimelineLog';
import { clockOf, seconds } from '@/incident/model';
import { TimelineView } from '@/timeline/TimelineView';
import { PLACEHOLDER } from './placeholder-data';
import { WINTER_STORM, WINTER_STORM_ACTIVITY } from './winter-storm/crisis';

// Placeholder replay assembled from the bundled winter-storm exercise.
const start = seconds(WINTER_STORM.start);
const end = seconds(WINTER_STORM.end);
const defaultTime = seconds(WINTER_STORM.initial);
const events = WINTER_STORM_ACTIVITY.map(({ id, at, title, original, source, sender, lang, disputed, kind }) => {
  const Icon = SOURCE_ICON[kind];
  return {
    id,
    time: seconds(at),
    text: kind === 'log' ? title.replaceAll(' · ', '\n') : title,
    original: original?.replaceAll(' · ', '\n'),
    source: source.replaceAll(' · ', ', '),
    reporter: sender,
    language: lang,
    disputed,
    icon: <Icon />,
  };
});
const milestoneLabels: Record<string, string> = {
  '13:45': 'Code orange',
  '14:50': 'Offshore stops',
  '15:12': 'Both circuits trip',
  '16:55': 'Federal response',
  '18:15': 'Margin restored',
  '19:46': 'Peak passes',
  '20:47': 'Shift handover',
};
const milestones = WINTER_STORM.phases.map(({ at, text }) => ({
  time: seconds(at), label: milestoneLabels[at] ?? text, detail: text,
}));
const speeds = [15, 30, 120];
const labels = {
  ...PLACEHOLDER.replay,
  title: 'Timeline and log',
  restart: 'Replay from the start',
  end: 'Back to end',
  complete: 'End of recording',
  status: (time: string) => `Read-only replay at ${time}`,
  helpTitle: 'About replay',
  help: 'Press play or drag the white line to see earlier events. Back to end shows the last state.',
  log: 'Log',
  empty: 'No events recorded by this time.',
  count: (count: number) => `${count} ${count === 1 ? 'event' : 'events'}, newest first. Select an event to read the full message and move the playhead.`,
  jump: (time: string, text: string) => `Jump to ${time} ${text}`,
};

export function ActivityReplay() {
  const [time, setTime] = useState(defaultTime);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(30);
  const stop = useCallback(() => setPlaying(false), []);
  useCrisisClock({ now: time, end, playing, speed: (speed * 60) as ClockSpeed, onChange: setTime, onStop: stop });

  return (
    <TimelineView events={events} milestones={milestones} start={start} end={end} time={time} tickInterval={1800} playing={playing}
      speed={speed} speeds={speeds} formatTime={clockOf} labels={labels} onSpeedChange={setSpeed}
      onSeek={(next) => { stop(); setTime(next); }}
      onRestart={() => { setTime(start); setPlaying(true); }}
      onTogglePlayback={() => {
        if (!playing && time >= end) setTime(start);
        setPlaying(!playing);
      }} />
  );
}
