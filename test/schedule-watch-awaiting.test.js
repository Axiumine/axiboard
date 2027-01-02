// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watch of the conditions, when the session of a run ends its turn and waits for others (session-awaiting.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { watchRig } = require('../testing/schedule-watch-rig');

test('a session that ended its turn to wait for others is not finished: its run is over once it waits for nothing', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.work(w.run('s1'));
  w.idle('s1');
  w.session('s1', { busy: true }); // what it awaits counts as work (app/schedule-wiring.ts)
  w.event('session-awaiting', 's1', { since: 1, until: 2, for: [] }, null);
  await w.settle();
  w.commit('half done');
  assert.equal(await w.check(), null);
  assert.equal(w.awaiting(), 's1');
  w.session('s1', { busy: false });
  w.event('session-awaiting', 's1', null, null);
  await w.settle();
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null, 'what it did while it waited is its own');
});
