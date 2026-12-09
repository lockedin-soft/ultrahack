import {test} from 'node:test';
import assert from 'node:assert/strict';
import smoke from '../examples/smoke.json';
import storyboard from '../examples/storyboard.json';
import {editSchema} from '../src/timeline';

// Validate distributed editor inputs without pinning their editable shot durations.
for (const [mode, input] of [['smoke', smoke], ['demo', storyboard]] as const) {
  test(`${mode} example is a valid edit with the correct disclosure mode`, () => {
    const edit = editSchema.parse(input);
    assert.equal(edit.mode, mode);
  });
}
