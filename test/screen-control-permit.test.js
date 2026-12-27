// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a step may do with the screen (src/main/screen-control/permit.ts), with sights that are made up.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { windowOf } = require('../testing/screen-fakes');

const { Permit } = require(srcPaths.file('src/main/screen-control/permit'));

test('what the system did not unlock takes the yes back: nothing may be done with it, and a new yes gives no more time', async () => {
  let looker;
  let now = 0;
  let allowed = 0;
  const sights = {
    shoot: async (who, app, signal) => {
      looker = who;
      await who.allow({ kind: 'app', app }, { signal, code: null });
      return { window: windowOf({ app }) };
    },
  };
  const deps = {
    plans: { current: () => null, mayUseApp: () => true },
    sights,
    hands: {},
    allow: async () => {},
    allowed: () => {
      allowed += 1;
    },
    isOn: () => true,
    clock: { steady: () => now, wall: () => now },
  };
  const permit = new Permit(deps, { step: { step: { marks: [] } }, by: { provider: 'local', model: 'qwen', effort: '' }, minutes: 15 }, () => {});
  const signal = new AbortController().signal;
  await permit.shoot('Numbers', signal);
  assert.deepEqual([permit.leftMs, looker.mayStill(), allowed], [15 * 60_000, true, 1]);
  looker.takeBack({ kind: 'app', app: 'Numbers' });
  assert.deepEqual([permit.leftMs, looker.mayStill()], [null, false]);
  now = 60_000;
  await permit.shoot('Numbers', signal);
  assert.deepEqual([permit.leftMs, looker.mayStill(), allowed], [14 * 60_000, true, 2]);
});
