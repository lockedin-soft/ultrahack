import type { IncidentTimeFormat } from './types';

/** Incident times are shown in the control room's time zone, whatever the browser's zone is. */
export const INCIDENT_TIME_ZONE = 'Europe/Brussels';

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: INCIDENT_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: INCIDENT_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' });

/** "15:50", or "19 Jan 2027 15:50" with the date. The data has minute precision, so there are no seconds. */
export function formatIncidentTime(iso: string, format: IncidentTimeFormat = 'time') {
  const date = new Date(iso);
  return format === 'date-time' ? `${DATE.format(date)} ${TIME.format(date)}` : TIME.format(date);
}
