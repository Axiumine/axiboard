// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session that main spawned once is started with again (src/common/started-launch.ts): its options, less what
// main records once when it starts a session.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { startedOptions } = require(paths.file('src/common/started-launch.ts'));

test('the plan item and the schedule are left out, and the rest is kept as it is', () => {
  const options = { initialPrompt: 'go', forkFrom: 'src', planItem: { itemText: 'x' }, scheduleId: 's1' };
  assert.deepEqual(startedOptions(options), { initialPrompt: 'go', forkFrom: 'src' });
  assert.ok('planItem' in options && 'scheduleId' in options, 'the launch kept is not changed');
  assert.deepEqual(startedOptions({ model: 'opus' }), { model: 'opus' });
});

test('with nothing left, or none given, it is none', () => {
  assert.equal(startedOptions({ planItem: { itemText: 'x' }, scheduleId: 's1' }), null);
  assert.equal(startedOptions({}), null);
  assert.equal(startedOptions(null), null);
  assert.equal(startedOptions(undefined), null);
});
