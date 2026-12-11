import assert from 'node:assert/strict';
import test from 'node:test';
import { seconds } from '../src/incident/model';
import { createTimelineTimeFormat, timelineTicks } from '../src/incident/timeline-time';

// ENTSO-E factual report, Table 3-1 and Chapter 4 (all times in CEST).
// https://www.entsoe.eu/publications/blackout/28-april-2025-iberian-blackout/
const firstTrip = '2025-04-28T12:33:21.407+02:00';
const laterTrip = '2025-04-28T10:33:21.535Z';
const portugueseRestoration = '2025-04-29T00:22:00+02:00';
const spanishRestoration = '2025-04-29T04:00:00+02:00';

test('subsecond events stay distinct and chronological across timestamp offsets', () => {
  const format = createTimelineTimeFormat(firstTrip, spanishRestoration, 'Europe/Madrid');
  assert.equal(Math.round((seconds(laterTrip) - seconds(firstTrip)) * 1000), 128);
  assert.match(format(seconds(firstTrip), true), /28 Apr.*12:33:21[.,]407/);
  assert.match(format(seconds(laterTrip), true), /28 Apr.*12:33:21[.,]535/);
});

test('the restoration reads on the next calendar date and the axis stays bounded', () => {
  const format = createTimelineTimeFormat(firstTrip, spanishRestoration, 'Europe/Madrid');
  const ticks = timelineTicks(seconds(firstTrip), seconds(spanishRestoration));
  assert.match(format(seconds(portugueseRestoration)), /29 Apr.*00:22/);
  assert.ok(ticks.some((tick) => format(tick).includes('29 Apr')));
  assert.ok(ticks.length <= 8);
  assert.ok(timelineTicks(0, 60 * 86400).length <= 8);
});

test('exercise times still parse and format in the same relative timeline', () => {
  const format = createTimelineTimeFormat('13:45', '21:00', 'Europe/Brussels');
  assert.equal(seconds('17:48'), 64080);
  assert.equal(format(seconds('17:48'), true), '17:48:00');
  assert.ok(Number.isNaN(seconds('2025-04-28T12:33:00')));
});
