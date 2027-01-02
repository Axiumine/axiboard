// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createQuotaGate } = require(srcPaths.file('src/main/factory/quota'));

const SETTINGS = { quotaPausePercent: 80, runWithoutQuota: false };

/** A gate over scripted usage answers (a function or a value per call); `dirs` maps a project to its config folder. */
function setup({ answers = [], settings = SETTINGS, dirs = {}, stored, clockAt = 1_000_000 } = {}) {
  const calls = [];
  const clock = { t: clockAt };
  const gate = createQuotaGate({
    fetchUsage: async (dir) => {
      calls.push(dir);
      const answer = answers[calls.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    configDirOf: (id) => (id in dirs ? dirs[id] : null),
    settings: () => settings,
    now: () => clock.t,
    ...(stored === undefined ? {} : { stored }),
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

test('a failed ask keeps the last good reading and is not repeated for a minute', async () => {
  const { gate, calls, clock } = setup({ answers: [usage(30, 5), new Error('x')] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal(calls.length, 2);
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

test('a failed ask after a good reading keeps the good one for 15 minutes, then it is unreadable', async () => {
  const { gate, clock } = setup({ answers: [usage(30, 5), new Error('x'), null, 'text', new Error('y')] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  clock.t += 13 * 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable');
});

test('a stand-in is judged against the limits like a reading: a full week still pauses', async () => {
  const { gate, clock } = setup({ answers: [usage(30, 96), new Error('x')] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'quota');
});

test('a failed ask reuses the last good reading only while it is at most 15 minutes old', async () => {
  const failed = new Error('x');
  const { gate, clock } = setup({ answers: [usage(30, 5), failed, failed, failed] });
  await gate.check('p');
  clock.t += 15 * 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30, 'exactly 15 minutes old still stands in');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable', 'older than that: no reading');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable', 'failing again does not make the old reading young');
});

test('a fresh reading after a long failure starts the age again', async () => {
  const failed = new Error('x');
  const { gate, clock } = setup({ answers: [usage(30, 5), failed, usage(40, 5), failed] });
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
    [{ limits: [sessionRow(80)] }, 'quota'],
    [{ limits: [sessionRow(79)] }, null],
    [{ limits: [weekly(95)] }, 'quota'],
    [{ limits: [weekly(94)] }, null],
    [{ seven_day: { utilization: 99 } }, 'quota'],
  ];
  for (const [answer, pausedBy] of cases) assert.equal((await setup({ answers: [answer] }).gate.check('p')).pausedBy, pausedBy);
});

test('a threshold of 0 does not pause on a window that is unknown', async () => {
  const { gate } = setup({ answers: [{ limits: [weekly(1)] }], settings: { ...SETTINGS, quotaPausePercent: 0 } });
  assert.equal((await gate.check('p')).pausedBy, null);
});

/** A store of readings in memory, with the calls it got. */
function memory(initial = {}) {
  const kept = new Map(Object.entries(initial));
  const saved = [];
  return {
    kept,
    saved,
    stored: {
      load: (key) => kept.get(key),
      save: (key, good) => {
        saved.push([key, good]);
        kept.set(key, good);
      },
    },
  };
}

const GOOD = (at, week = 12) => ({ at, reading: { sessionPercent: null, weekPercent: week, resetsAt: '2026-12-20T00:00:00.000Z' } });

test('a good reading is saved with its time, one per config folder', async () => {
  const { stored, saved } = memory();
  const { gate, clock } = setup({ answers: [usage(30, 5), usage(40, 6)], stored, dirs: { a: '/cfg/a' } });
  await gate.check('p');
  await gate.check('a');
  assert.deepEqual(
    saved.map(([key, good]) => [key, good.at, good.reading.sessionPercent]),
    [
      ['\0default', clock.t, 30],
      ['/cfg/a', clock.t, 40],
    ],
  );
});

test('after a restart a failed ask right at the start uses the stored reading instead of pausing as unreadable', async () => {
  const { stored } = memory({ '\0default': GOOD(1_000_000 - 5 * 60_000) });
  const { gate, calls } = setup({ answers: [new Error('x')], stored });
  assert.deepEqual(await gate.check('p'), { sessionPercent: null, weekPercent: 12, resetsAt: '2026-12-20T00:00:00.000Z', pausedBy: null });
  assert.equal(calls.length, 1);
});

test('after a restart a failed ask uses the stored reading too, and a good answer replaces it', async () => {
  const { stored, saved } = memory({ '\0default': GOOD(1_000_000 - 60_000) });
  const failed = setup({ answers: [new Error('offline')], stored });
  assert.equal((await failed.gate.check('p')).weekPercent, 12);
  assert.deepEqual(saved, []);
  const good = setup({ answers: [usage(20, 7)], stored });
  assert.equal((await good.gate.check('p')).weekPercent, 7);
  assert.equal(saved.length, 1);
});

test('the reading kept for the account the app was started for stands in only for that account after a restart', async (t) => {
  const before = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  });
  const { stored } = memory();
  const start = (folder, answer) => {
    process.env.CLAUDE_CONFIG_DIR = folder;
    return setup({ answers: [answer], stored, dirs: { p: undefined } });
  };
  assert.equal((await start('/cfg/a', usage(88, 5)).gate.check('p')).pausedBy, 'quota');
  assert.equal((await start('/cfg/b', new Error('x')).gate.check('p')).pausedBy, 'unreadable');
  assert.equal((await start('', new Error('x')).gate.check('p')).pausedBy, 'unreadable');
  assert.equal((await start('/cfg/a', new Error('x')).gate.check('p')).sessionPercent, 88);
});

test('a stored reading older than 15 minutes is no stand-in: unreadable, as with no reading at all', async () => {
  const { stored } = memory({ '\0default': GOOD(1_000_000 - 15 * 60_000 - 1) });
  const { gate } = setup({ answers: [new Error('x')], stored });
  assert.deepEqual(await gate.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: 'unreadable' });
  const exact = memory({ '\0default': GOOD(1_000_000 - 15 * 60_000) });
  assert.equal((await setup({ answers: [new Error('x')], stored: exact.stored }).gate.check('p')).weekPercent, 12);
});

test('a stored value of another shape is ignored, and a store that throws changes nothing', async () => {
  const bad = [
    undefined,
    null,
    'x',
    { at: 'now', reading: {} },
    { at: 1 },
    { at: 1_000_000, reading: { sessionPercent: 'x', weekPercent: null, resetsAt: null } },
    { at: 1_000_000, reading: { sessionPercent: null, weekPercent: 'x', resetsAt: null } },
    { at: 1_000_000, reading: { sessionPercent: null, weekPercent: 1, resetsAt: 5 } },
  ];
  for (const value of bad) {
    const { gate } = setup({ answers: [new Error('x')], stored: memory({ '\0default': value }).stored });
    assert.equal((await gate.check('p')).pausedBy, 'unreadable');
  }
  const broken = {
    load: () => {
      throw new Error('db');
    },
    save: () => {
      throw new Error('db');
    },
  };
  const { gate } = setup({ answers: [usage(30, 5), new Error('x')], stored: broken });
  assert.equal((await gate.check('p')).sessionPercent, 30);
});

test('a reading is as old as its answer says, not as the moment it was given', async () => {
  const { stored, saved } = memory();
  const readAt = 1_000_000 - 10 * 60_000;
  const { gate, clock } = setup({ answers: [{ ...usage(30, 5), readAt }, new Error('x'), new Error('x')], stored });
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal(saved[0][1].at, readAt);
  clock.t += 5 * 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable', '16 minutes after it was read');
});

test('a stand-in says nothing of a window that started again since', async () => {
  const resets = new Date(1_000_000 + 5 * 60_000).toISOString();
  const both = setup({ answers: [usage(100, 10, resets), new Error('x'), new Error('x')] });
  assert.equal((await both.gate.check('p')).pausedBy, 'quota');
  both.clock.t += 5 * 60_000 - 1;
  assert.equal((await both.gate.check('p')).sessionPercent, 100);
  both.clock.t += 1;
  assert.deepEqual(await both.gate.check('p'), { sessionPercent: null, weekPercent: 10, resetsAt: null, pausedBy: null }, 'what is known of the week still counts');
  const only = setup({ answers: [{ limits: [weekly(20, resets)] }, new Error('x')] });
  await only.gate.check('p');
  only.clock.t += 5 * 60_000;
  assert.equal((await only.gate.check('p')).pausedBy, 'unreadable', 'with no window left there is no reading');
});

test('one source for each provider: the usage a stage waits for is the one of the provider it runs on', async () => {
  const { createQuotaSources } = require(srcPaths.file('src/main/factory/quota'));
  const view = (percent) => ({ sessionPercent: percent, weekPercent: null, resetsAt: null, pausedBy: null });
  const asked = [];
  const sources = createQuotaSources({
    claude: {
      check: async (id) => {
        asked.push(['claude', id]);
        return view(1);
      },
    },
    codex: {
      check: async (id) => {
        asked.push(['codex', id]);
        return view(2);
      },
    },
  });
  assert.equal((await sources.check('p')).sessionPercent, 1);
  assert.equal((await sources.check('p', 'claude')).sessionPercent, 1);
  assert.equal((await sources.check('p', 'codex')).sessionPercent, 2);
  assert.deepEqual(asked, [
    ['claude', 'p'],
    ['claude', 'p'],
    ['codex', 'p'],
  ]);
  assert.deepEqual(await sources.check('p', 'opencode'), { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null }, 'no source: never paused by itself');
  assert.equal((await createQuotaSources({}).check('p')).pausedBy, null);
});
