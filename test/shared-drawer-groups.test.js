// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/drawer-groups.ts: the side bar's groupings and the bands of "Time".
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { GROUP_MODES, TIME_GROUPS, startOfDay, timeBand } = require('../shared/src/drawer-groups.ts');

test('the groupings offered, the first one the default', () => {
  assert.deepEqual(
    GROUP_MODES.map(([mode]) => mode),
    ['time', 'track', 'state', 'next', 'launcher'],
  );
  assert.equal(TIME_GROUPS[0][0], 'now');
});

test('a time falls in the band of its day', () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  const today = startOfDay(now);
  const day = 86400000;
  assert.equal(today, new Date(2026, 5, 15).getTime());
  assert.deepEqual(
    [today, today - day, today - 6 * day, today - 29 * day, today - 30 * day].map((time) => timeBand(time, now)),
    ['today', 'yesterday', 'week', 'month', 'older'],
  );
});
