// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A CLI whose database or sessions folder appears while the app runs is watched from then on (app/late-harness-watch.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { watchLateHarnesses } = require(srcPaths.file('src/main/app/late-harness-watch'));

function setup({ pending = false, disabled = [] } = {}) {
  const there = new Set(['codex']);
  const calls = [];
  const timers = [];
  const harness = (id, extra = {}) => ({
    id,
    folderPrefix: `${id}:`,
    available: () => there.has(id),
    folderPath: (rest) => `/demo/${id}/${rest}`,
    listTranscripts: (dir) => [`${dir}/a.jsonl`],
    ...extra,
  });
  const harnesses = [{ id: 'claude', folderPrefix: null, available: () => false }, harness('codex'), harness('rollout'), harness('opencode', { watchPaths: () => [] })];
  const note =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const deps = {
    allHarnesses: () => harnesses,
    harnessEnabled: (id) => !disabled.includes(id),
    hasPendingLaunches: () => pending,
    resolvePendingLaunches: note('resolve'),
    pendingLaunchTags: () => ['tag'],
    sessionCache: { changedFolders: ({ id }) => [`${id}:one`] },
    refreshFolder: note('refresh'),
    refreshHarnessTitles: note('titles'),
    notifyRendererProjectsChanged: note('notify'),
    emit: note('emit'),
    log: { info() {}, error: note('error') },
    setTimeout: (fn) => {
      const timer = { fn, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => {
      timer.cleared = true;
    },
  };
  const create = () => ({ startHarnessWatchers: note('start'), stopHarnessWatchers: note('stop') });
  const watchers = watchLateHarnesses(create, () => deps);
  /** The look that is due. */
  const tick = () => timers.at(-1).fn();
  return { watchers, there, calls, timers, tick };
}

test('a database that appears later starts the watchers again, and what it already holds is read', () => {
  const { watchers, there, calls, timers, tick } = setup({ pending: true, disabled: ['rollout'] });
  watchers.startHarnessWatchers();
  tick();
  assert.deepEqual(calls.splice(0), [['start']]);
  there.add('opencode');
  tick();
  assert.deepEqual(
    calls.map(([name, arg]) => [name, arg?.id ?? arg]),
    [
      ['stop', undefined],
      ['start', undefined],
      ['resolve', ['tag']],
      ['refresh', 'opencode:one'],
      ['titles', 'opencode'],
      ['notify', 'sessions'],
      ['emit', 'harnesses-changed'],
    ],
  );
  assert.equal(calls[2][2], 'opencode');
  assert.equal(timers.length, 2, 'nothing is left to wait for');
});

test('a sessions folder that appears later has its transcripts offered to the launches that wait, the others are still awaited', () => {
  const { watchers, there, calls, timers, tick } = setup({ pending: true });
  watchers.startHarnessWatchers();
  there.add('rollout');
  tick();
  assert.deepEqual(
    calls.filter(([name]) => name === 'resolve'),
    [['resolve', ['/demo/rollout/one/a.jsonl']]],
  );
  assert.equal(timers.length, 2, 'opencode is still awaited');
});

test('stopping the watchers ends the look, and with every CLI there none is made', () => {
  const { watchers, there, calls, timers } = setup();
  watchers.startHarnessWatchers();
  watchers.stopHarnessWatchers();
  assert.equal(timers[0].cleared, true);
  for (const id of ['rollout', 'opencode']) there.add(id);
  calls.length = 0;
  watchers.startHarnessWatchers();
  assert.equal(timers.length, 1);
  assert.deepEqual(calls, [['start']]);
});

test('a look that fails is logged, and the next one comes', () => {
  const { watchers, there, calls, timers, tick } = setup();
  watchers.startHarnessWatchers();
  there.has = () => {
    throw new Error('no disk');
  };
  tick();
  assert.equal(calls.at(-1)[0], 'error');
  assert.equal(timers.length, 2);
});
