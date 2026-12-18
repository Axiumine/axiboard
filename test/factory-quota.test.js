// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createQuotaGate } = require(srcPaths.file('src/main/factory/quota'));

const SETTINGS = { quotaPausePercent: 80, runWithoutQuota: false };

/** A gate over scripted usage answers (a function or a value per call); `dirs` maps a project to its config folder. */
function setup({ answers = [], settings = SETTINGS, dirs = {} } = {}) {
  const calls = [];
  const clock = { t: 1_000_000 };
  const gate = createQuotaGate({
    fetchUsage: async (dir) => {
      calls.push(dir);
      const answer = answers[calls.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    configDirOf: (id) => dirs[id] ?? null,
    settings: () => settings,
    now: () => clock.t,
  });
  return { gate, calls, clock };
}

const usage = (session, week, resets) => ({ five_hour: { utilization: session, resets_at: resets }, seven_day: { utilization: week } });

test('a reading under the limits is not paused, and ISO resets_at stays ISO', async () => {
  const { gate } = setup({ answers: [usage(40.5, 10, '2026-12-18T10:00:00+00:00')] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: 40.5, weekPercent: 10, resetsAt: '2026-12-18T10:00:00.000Z', pausedBy: null });
});

test('resets_at in epoch seconds becomes ISO', async () => {
  const { gate } = setup({ answers: [usage(1, 1, 1_766_000_000)] });
  assert.equal((await gate.check('p')).resetsAt, new Date(1_766_000_000_000).toISOString());
});

test('a resets_at that is neither a time nor a number is null', async () => {
  const { gate } = setup({ answers: [usage(1, 1, 'soon')] });
  assert.equal((await gate.check('p')).resetsAt, null);
});

test('the 5-hour window at the pause percent pauses by quota', async () => {
  const { gate } = setup({ answers: [usage(80, 10)] });
  assert.equal((await gate.check('p')).pausedBy, 'quota');
});

test('the week at 95 pauses by quota whatever the session says', async () => {
  const { gate } = setup({ answers: [usage(1, 95)] });
  assert.equal((await gate.check('p')).pausedBy, 'quota');
});

test('a week that is missing is read as null and does not pause', async () => {
  const { gate } = setup({ answers: [{ five_hour: { utilization: 10 } }] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: 10, weekPercent: null, resetsAt: null, pausedBy: null });
});

test('the settings are read on every check, the usage only once a minute', async () => {
  const { gate, calls, clock } = setup({ answers: [usage(50, 10), usage(50, 10)] });
  assert.equal((await gate.check('p')).pausedBy, null);
  clock.t += 59_999;
  assert.equal((await gate.check('p')).sessionPercent, 50);
  assert.equal(calls.length, 1);
  clock.t += 1;
  await gate.check('p');
  assert.equal(calls.length, 2);
});

test('the cache is per config folder', async () => {
  const { gate, calls } = setup({ answers: [usage(10, 1), usage(20, 2), usage(30, 3)], dirs: { a: '/cfg/a', b: '/cfg/b' } });
  assert.equal((await gate.check('a')).sessionPercent, 10);
  assert.equal((await gate.check('b')).sessionPercent, 20);
  assert.equal((await gate.check('a')).sessionPercent, 10);
  assert.equal((await gate.check('none')).sessionPercent, 30);
  assert.deepEqual(calls, ['/cfg/a', '/cfg/b', null]);
});

test('a 429 keeps the last good reading and is not asked again for a minute', async () => {
  const { gate, calls, clock } = setup({ answers: [usage(30, 5), { _rateLimited: true, retryAfterSeconds: 30 }] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal(calls.length, 2);
});

test('a 429 with no good reading is unreadable', async () => {
  const { gate } = setup({ answers: [{ _rateLimited: true, retryAfterSeconds: 0 }] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: 'unreadable' });
});

test('a failed ask, a null and a shape with neither window are no reading', async () => {
  const noPercent = [{ kind: 'session', percent: null }, { kind: 'weekly_all' }, { kind: 'other', percent: 90 }, null, 'x'];
  for (const answer of [new Error('offline'), null, 'text', {}, { five_hour: null }, { five_hour: { utilization: null } }, { limits: 'no' }, { limits: noPercent }]) {
    const { gate } = setup({ answers: [answer] });
    assert.equal((await gate.check('p')).pausedBy, 'unreadable');
  }
});

test('no reading runs anyway when runWithoutQuota is on', async () => {
  const { gate } = setup({ answers: [null], settings: { ...SETTINGS, runWithoutQuota: true } });
  assert.equal((await gate.check('p')).pausedBy, null);
});

test('an error after a good reading is unreadable, and a later 429 still has the good one', async () => {
  const { gate, clock } = setup({ answers: [usage(30, 5), new Error('x'), { _rateLimited: true, retryAfterSeconds: 1 }] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
});

test('a 429 reuses the last good reading only while it is at most 15 minutes old', async () => {
  const limited = { _rateLimited: true, retryAfterSeconds: 30 };
  const { gate, clock } = setup({ answers: [usage(30, 5), limited, limited, limited] });
  await gate.check('p');
  clock.t += 15 * 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30, 'exactly 15 minutes old still stands in');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable', 'older than that: no reading');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable', 'being refused again does not make the old reading young');
});

test('a fresh reading after a long 429 starts the age again', async () => {
  const limited = { _rateLimited: true, retryAfterSeconds: 30 };
  const { gate, clock } = setup({ answers: [usage(30, 5), limited, usage(40, 5), limited] });
  await gate.check('p');
  clock.t += 20 * 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 40);
  clock.t += 10 * 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 40);
});

const weekly = (percent, resets_at) => ({ kind: 'weekly_all', percent, resets_at });
const sessionRow = (percent, resets_at) => ({ kind: 'session', percent, resets_at });

test('the real answer has no five_hour: the week comes from seven_day or from the weekly_all row, and it is a reading', async () => {
  const raw = { five_hour: null, seven_day: { utilization: 12, resets_at: '2026-12-20T00:00:00Z' }, limits: [{ kind: 'weekly_scoped', percent: 99 }] };
  assert.deepEqual(await setup({ answers: [raw] }).gate.check('p'), { sessionPercent: null, weekPercent: 12, resetsAt: '2026-12-20T00:00:00.000Z', pausedBy: null });
  const rows = { seven_day: null, limits: [{ kind: 'weekly_scoped', percent: 99 }, weekly(12, '2026-12-21T00:00:00Z')] };
  assert.deepEqual(await setup({ answers: [rows] }).gate.check('p'), { sessionPercent: null, weekPercent: 12, resetsAt: '2026-12-21T00:00:00.000Z', pausedBy: null });
});

test('only a session row: the 5-hour window is read from it, with its reset', async () => {
  const { gate } = setup({ answers: [{ limits: [sessionRow(30, 1_766_000_000)] }] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: 30, weekPercent: null, resetsAt: new Date(1_766_000_000_000).toISOString(), pausedBy: null });
});

test('both in the rows: the reset is the session one, and five_hour wins over a row', async () => {
  const { gate } = setup({ answers: [{ limits: [weekly(10, '2026-12-21T00:00:00Z'), sessionRow(20, '2026-12-18T15:00:00Z')] }, { five_hour: { utilization: 5 }, limits: [sessionRow(60)] }], dirs: { b: '/b' } });
  assert.deepEqual(await gate.check('p'), { sessionPercent: 20, weekPercent: 10, resetsAt: '2026-12-18T15:00:00.000Z', pausedBy: null });
  assert.deepEqual(await gate.check('b'), { sessionPercent: 5, weekPercent: null, resetsAt: null, pausedBy: null });
});

test('a known session without a reset does not borrow the week reset', async () => {
  const { gate } = setup({ answers: [{ limits: [sessionRow(20), weekly(10, '2026-12-21T00:00:00Z')] }] });
  assert.equal((await gate.check('p')).resetsAt, null);
});

test('with only one window known, it pauses when it reaches its threshold, and not before', async () => {
  const cases = [
    [{ limits: [sessionRow(80)] }, 'quota'], [{ limits: [sessionRow(79)] }, null],
    [{ limits: [weekly(95)] }, 'quota'], [{ limits: [weekly(94)] }, null],
    [{ seven_day: { utilization: 99 } }, 'quota'],
  ];
  for (const [answer, pausedBy] of cases) assert.equal((await setup({ answers: [answer] }).gate.check('p')).pausedBy, pausedBy);
});

test('a threshold of 0 does not pause on a window that is unknown', async () => {
  const { gate } = setup({ answers: [{ limits: [weekly(1)] }], settings: { ...SETTINGS, quotaPausePercent: 0 } });
  assert.equal((await gate.check('p')).pausedBy, null);
});
