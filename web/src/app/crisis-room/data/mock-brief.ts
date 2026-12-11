/*
 * ILLUSTRATIVE DATA — not from the exercise dataset. It reproduces the crisis room design reference (LOCK-79).
 * Only mock-source.ts imports this file.
 */
import type { CrisisRoomBrief } from '../types';

export const MOCK_BRIEF: CrisisRoomBrief = {
  breadcrumb: ['Axiom', 'Crisis room'],
  dataNotice: 'Illustrative data',
  timeZone: 'CET',
  now: '19:02',
  reportAt: '18:53',
  eyebrow: 'Coordinator brief',
  headline: 'Power interruptions reported in two districts',
  summary: 'One substation is back under voltage. Supply to customers remains unconfirmed.',
  metrics: { incidents: 3, 'assets-out': 5, conflicts: 2, actions: 7 },
  locations: [
    { id: 'north-substation', marker: 1, name: 'North substation', status: 'out', at: '18:44' },
    { id: 'east-substation', marker: 2, name: 'East substation', status: 'out', at: '18:39' },
    { id: 'central-substation', marker: 3, name: 'Central substation', status: 'reenergized', at: '18:53' },
    { id: 'north-circuit-a', name: 'North circuit A', status: 'out', at: '18:41' },
    { id: 'north-circuit-b', name: 'North circuit B', status: 'out', at: '18:34' },
    { id: 'east-circuit-a', name: 'East circuit A', status: 'out', at: '18:32' },
    { id: 'west-substation', name: 'West substation', status: 'restricted', at: '18:28' },
  ],
  schematic: {
    nodes: [
      { marker: 1, x: 31, y: 24, labelAt: 'above' },
      { marker: 3, x: 59, y: 42, labelAt: 'below' },
      { marker: 2, x: 70, y: 77, labelAt: 'below' },
    ],
    lines: [
      // District boundaries: quiet curves behind the feeders.
      { kind: 'boundary', points: [[0, 50], [25, 42], [45, 20], [70, 5], [100, 0]] },
      { kind: 'boundary', points: [[10, 100], [12, 70], [28, 48], [55, 30], [100, 28]] },
      { kind: 'boundary', points: [[30, 30], [55, 55], [80, 70], [100, 72]] },
      { kind: 'boundary', points: [[70, 0], [80, 40], [78, 100]] },
      // Feeders between the substations.
      { kind: 'feeder', points: [[16, 15], [31, 24], [59, 42], [77, 14]] },
      { kind: 'feeder', points: [[31, 24], [24, 65]] },
      { kind: 'feeder', points: [[31, 24], [50, 55], [70, 77], [85, 95]] },
      { kind: 'feeder', points: [[59, 42], [70, 77]] },
      { kind: 'feeder', points: [[70, 77], [92, 82]] },
    ],
  },
  priorities: [
    { id: 'verify-supply', status: 'awaiting-confirmation', title: 'Verify supply to customers', owner: 'Distribution operator' },
    { id: 'assess-damage', status: 'in-progress', title: 'Assess field damage', owner: 'Field operations' },
    { id: 'public-update', status: 'awaiting-decision', title: 'Review public update', owner: 'Communications' },
  ],
  changes: [
    { id: 'reenergized', at: '18:53', title: 'Substation re-energized', status: 'reenergized' },
    { id: 'area-revised', at: '18:42', title: 'Outage area revised' },
    { id: 'statement', at: '18:30', title: 'Public statement issued' },
  ],
};
