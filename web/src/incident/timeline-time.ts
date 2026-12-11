import { clockOf, seconds, type Clock } from './model';

export type TimelineTimeFormat = (time: number, precise?: boolean) => string;

export function createTimelineTimeFormat(start: Clock, end: Clock, timeZone: string): TimelineTimeFormat {
  if (!start.includes('T')) return clockOf;

  const day = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: 'short', day: 'numeric' });
  const crossesDate = day.format(seconds(start) * 1000) !== day.format(seconds(end) * 1000);
  const options = {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(crossesDate && { day: 'numeric', month: 'short' }),
  } satisfies Intl.DateTimeFormatOptions;
  const minute = new Intl.DateTimeFormat('en-GB', options);
  const second = new Intl.DateTimeFormat('en-GB', { ...options, second: '2-digit' });
  const millisecond = new Intl.DateTimeFormat('en-GB', { ...options, second: '2-digit', fractionalSecondDigits: 3 });

  return (time, precise) => {
    const timestamp = Math.round(time * 1000);
    const formatter = precise ? timestamp % 1000 ? millisecond : second : minute;
    return formatter.format(timestamp);
  };
}

const TICK_INTERVALS = [1, 5, 15, 30, 60, 300, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];

export function timelineStep(span: number) {
  return span <= 60 ? 0.001 : span <= 3600 ? 1 : 60;
}

export function timelineTicks(start: number, end: number, target = 7) {
  const ideal = (end - start) / target;
  const interval = TICK_INTERVALS.find((step) => step >= ideal) ?? Math.ceil(ideal / 86400) * 86400;
  const first = Math.ceil(start / interval) * interval;
  const count = Math.max(0, Math.floor((end - first) / interval) + 1);
  return Array.from({ length: count }, (_, index) => first + index * interval);
}
