import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {project} from '../replay.js';
const fixture = JSON.parse(readFileSync(new URL('../data/synthetic-incident.json', import.meta.url)));
const oracle = JSON.parse(readFileSync(new URL('../data/conflict-answer-key.json', import.meta.url)));
const at = hhmm => `2026-12-09T${hhmm}:00+01:00`;
const snapshot = hhmm => project(fixture, at(hhmm));
const asset = (state, id) => state.assets.find(a => a.id === id);
for (const checkpoint of oracle.checkpoints) {
  test(`answer key at ${checkpoint.at.slice(11,16)}`, () => {
    const state = project(fixture, checkpoint.at);
    assert.deepEqual(state.visible.map(e => e.id), checkpoint.visible_event_ids);
    assert.equal(state.assets.length, checkpoint.pin_count);
    assert.equal(new Set(state.assets.map(a => a.id)).size, checkpoint.pin_count);
    for (const [id, expected] of Object.entries(checkpoint.assets)) {
      const actual = asset(state, id);
      assert.equal(actual.display, expected.display);
      assert.equal(actual.confirmed, expected.confirmed);
      assert.equal(actual.coherence, expected.coherence);
      for (const source of expected.source_ids) assert.ok(actual.source_ids.includes(source));
    }
    const active = state.findings.filter(f => !['historical_stale_report', 'pending_confirmation'].includes(f.kind));
    assert.equal(active.length, checkpoint.active_finding_ids.length);
    for (const id of checkpoint.active_finding_ids) {
      const expected = oracle.planted_findings.find(f => f.id === id);
      assert.ok(active.some(f => f.kind === expected.kind && f.asset_id === expected.asset_id && f.stale_team === expected.stale_team));
    }
    if ('client_followup_due' in checkpoint) assert.equal(state.followups.length > 0, checkpoint.client_followup_due);
  });
}

test('uncertain Sable restoration retains outage until regional clarification', () => {
  const pending = snapshot('14:07');
  assert.equal(asset(pending, 'substation-sable').display, 'out_of_service');
  assert.ok(pending.findings.some(f => f.kind === 'unconfirmed_contradiction'));
  const resolved = snapshot('14:10');
  assert.equal(asset(resolved, 'substation-sable').display, 'out_of_service');
  assert.ok(!resolved.findings.some(f => f.kind === 'unconfirmed_contradiction'));
});
test('later press draft never overrides restoration evidence; confirmation is not withdrawal', () => {
  assert.equal(asset(snapshot('14:20'), 'substation-b').display, 'back_in_service_pending_regional_confirmation');
  assert.ok(snapshot('14:25').findings.some(f => f.kind === 'active_conflict'));
  assert.ok(snapshot('14:28').findings.some(f => f.kind === 'active_conflict'));
  assert.ok(!snapshot('14:29').findings.some(f => f.kind === 'active_conflict'));
});
test('maintenance stays potentially stale until explicit synthetic human receipt', () => {
  assert.ok(snapshot('14:25').findings.some(f => f.stale_team === 'maintenance-c'));
  assert.ok(!snapshot('14:28').findings.some(f => f.stale_team === 'maintenance-c'));
});
test('delayed historical outage never rolls back confirmed restoration', () => {
  const state = snapshot('14:22');
  assert.equal(asset(state, 'line-aster').display, 'back_in_service');
  assert.deepEqual(state.findings.find(f => f.kind === 'historical_stale_report').source_ids, ['e09', 'e11']);
  assert.ok(!state.findings.some(f => f.asset_id === 'line-aster' && f.kind === 'active_conflict'));
});
test('translated duplicate neither creates a conflict nor raises coherence', () => {
  assert.equal(asset(snapshot('13:50'), 'substation-sable').coherence, asset(snapshot('13:40'), 'substation-sable').coherence);
  assert.ok(!snapshot('13:50').findings.some(f => f.asset_id === 'substation-sable'));
});
test('all generated drafts are sourced, unsent and require human review at every event boundary', () => {
  const before = JSON.stringify(fixture);
  for (const event of fixture.events) {
    const state = project(fixture, event.received_at);
    const visible = new Set(state.visible.map(e => e.id));
    for (const draft of state.drafts) {
      assert.equal(draft.review_status, 'awaiting_human_review');
      assert.equal(draft.delivery, 'not_sent');
      assert.ok(draft.source_ids.length > 0 && draft.source_ids.every(id => visible.has(id)));
    }
  }
  assert.equal(JSON.stringify(fixture), before);
});
test('rewinding removes future sources, confirmations and follow-ups', () => {
  snapshot('14:29');
  const earlier = snapshot('13:30');
  assert.deepEqual(earlier.visible.map(e => e.id), ['e01']);
  assert.equal(earlier.followups.length, 0);
  assert.equal(earlier.drafts.length, 0);
  assert.equal(asset(earlier, 'substation-b').confirmed, 'out_of_service');
});
test('communication staleness and confirmer match the brief at 14:21', () => {
  const state = snapshot('14:21');
  assert.equal(asset(state, 'substation-b').resolver.id, 'north-duty');
  const conflict = state.findings.find(f => f.kind === 'active_conflict');
  assert.equal(conflict.owner_team, 'communication-room');
  assert.deepEqual(conflict.source_ids, ['e06', 'e10']);
  assert.deepEqual(state.findings.find(f => f.kind === 'potentially_stale_team').source_ids, ['e04', 'e06']);
  assert.equal(state.followups.length, 0);
});
