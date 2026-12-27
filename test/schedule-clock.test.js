// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/schedule-clock.ts: the clock fires 'schedule-due' for the main window's page; while that page is not
// there, or not loaded, a due launch is kept, once for each schedule, and goes out when the page has loaded.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createScheduleClock } = require(srcPaths.file('src/main/app/schedule-clock.ts'));

function setup(t, { ready = true } = {}) {
  // At the start of a minute (second 0 of the clock), so that the first tick is a whole minute away.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  const state = { ready, due: [], missed: [], dueError: null, missedError: null, busyAsked: [], resolveError: null, gone: new Set(), paused: new Set(), checkError: null };
  const seen = { events: [], lines: [], checks: [], started: [], answers: [] };
  const log = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...args) => seen.lines.push([level, ...args])]));
  const clock = createScheduleClock({
    projects: {
      dueSchedules: (now, isBusy) => {
        state.busyAsked.push(isBusy);
        if (state.dueError) {
          throw state.dueError;
        }
        return state.due;
      },
      missedSchedules: (now, isBusy) => {
        state.busyAsked.push(isBusy);
        if (state.missedError) {
          throw state.missedError;
        }
        return state.missed;
      },
      resolveScheduleLaunch: (id) => {
        if (state.resolveError === id) throw new Error('db locked');
        if (state.gone.has(id)) return { error: 'Schedule not found' };
        // A task named c-… has a condition.
        return id === 'bad' ? { error: 'folder is gone' } : { schedule: { name: `schedule ${id}`, condition: id.startsWith('c-') ? { commits: true } : null }, id };
      },
    },
    isBusy: (id) => id === 'busy',
    pausedReason: (id) => (state.paused.has(id) ? 'conditions off' : null),
    watch: {
      check: (id) => {
        seen.checks.push(id);
        if (state.checkError) return Promise.reject(state.checkError);
        return new Promise((resolve) => seen.answers.push(resolve));
      },
      started: (id, news) => seen.started.push([id, news]),
    },
    emit: (channel, launch) => seen.events.push([channel, launch.id]),
    windowReady: () => state.ready,
    log,
  });
  if (ready) clock.pageLoaded();
  return { clock, state, seen, tick: (ms) => t.mock.timers.tick(ms) };
}

const MINUTE = 60 * 1000;

test('the first tick is on the minute, then every minute; the catch-up comes twenty seconds after the start', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['a'];
  state.missed = ['m'];
  tick(20 * 1000);
  assert.deepEqual(seen.events, [['schedule-due', 'm']], 'the catch-up, before the first tick');
  tick(MINUTE);
  assert.deepEqual(seen.events.at(-1), ['schedule-due', 'a']);
  const count = seen.events.length;
  tick(MINUTE);
  assert.equal(seen.events.length, count + 1, 'again the next minute');
  assert.ok(seen.lines.some(([level, text]) => level === 'info' && text === '[schedule] catch-up: schedule m'));
  assert.ok(seen.lines.some(([level, text]) => level === 'info' && text === '[schedule] due: schedule a'));
});

test('a schedule that cannot be resolved is warned about, and the others go on', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['bad', 'a'];
  tick(MINUTE);
  assert.deepEqual(
    seen.events.map(([, id]) => id),
    ['a'],
  );
  assert.ok(seen.lines.some(([level, text]) => level === 'warn' && text === '[schedule] bad: folder is gone'));
});

test('one launch that throws is logged, and the next one still goes', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.resolveError = 'a';
  state.due = ['a', 'b'];
  tick(MINUTE);
  assert.deepEqual(
    seen.events.map(([, id]) => id),
    ['b'],
  );
  const failed = seen.lines.find(([level]) => level === 'error');
  assert.equal(failed[1], '[schedule] launching a failed');
  assert.equal(failed[2].message, 'db locked');
});

test('a tick or a catch-up that fails is logged, and the clock keeps going', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.dueError = new Error('tick broke');
  state.missedError = new Error('catch-up broke');
  tick(20 * 1000);
  tick(MINUTE);
  assert.ok(seen.lines.some(([level, text]) => level === 'error' && text === '[schedule] tick failed'));
  assert.ok(seen.lines.some(([level, text]) => level === 'error' && text === '[schedule] catch-up failed'));
  state.dueError = null;
  state.due = ['a'];
  tick(MINUTE);
  assert.deepEqual(seen.events, [['schedule-due', 'a']]);
});

test('the schedule that is busy is told to projects, which skips it', (t) => {
  const { clock, seen, state, tick } = setup(t);
  clock.start();
  tick(MINUTE);
  const isBusy = state.busyAsked.at(-1);
  assert.deepEqual(['busy', 'idle'].map(isBusy), [true, false]);
  assert.deepEqual(seen.events, []);
});

test('a launch that comes due while the page is not loaded is kept, once each, and goes when the page has loaded', (t) => {
  const { clock, state, seen, tick } = setup(t, { ready: false });
  clock.start();
  state.due = ['a', 'b'];
  tick(MINUTE);
  assert.deepEqual(seen.events, []);
  assert.deepEqual(
    seen.lines.filter(([, text]) => /wait/.test(text)).map(([, text]) => text),
    ['[schedule] 2 launch(es) wait for the main window to be loaded'],
  );
  state.due = ['a'];
  tick(MINUTE);
  assert.deepEqual(seen.events, [], 'a came due again: still one launch');
  assert.equal(seen.lines.filter(([, text]) => /wait/.test(text)).length, 1, 'and nothing new to say');
  state.due = ['c'];
  tick(MINUTE);
  assert.equal(seen.lines.filter(([, text]) => /wait/.test(text)).length, 2);
  state.ready = true;
  clock.pageLoaded();
  assert.deepEqual(
    seen.events.map(([, id]) => id),
    ['a', 'b', 'c'],
  );
  assert.ok(
    seen.lines.some(([, text]) => text === '[schedule] due: schedule a'),
    'with the reason it came due for',
  );
  clock.pageLoaded();
  assert.equal(seen.events.length, 3, 'nothing left to go');
});

test('a page that has loaded while nothing waits does nothing', (t) => {
  const { clock, seen } = setup(t);
  clock.pageLoaded();
  assert.deepEqual(seen.events, []);
  assert.deepEqual(seen.lines, []);
});

test('what was kept goes at the next minute too, when the window is there again by then', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.ready = false;
  state.due = ['a'];
  tick(MINUTE);
  state.due = [];
  state.ready = true;
  tick(MINUTE);
  assert.deepEqual(seen.events, [['schedule-due', 'a']]);
});

test('a page that loads again, or whose process is gone, is not there until it has loaded', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  clock.pageLeft();
  state.due = ['a'];
  tick(MINUTE);
  assert.deepEqual(seen.events, []);
  clock.pageLoaded();
  assert.deepEqual(seen.events, [['schedule-due', 'a']]);
});

test('a window that is gone is not there, though its page had loaded', (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.ready = false;
  state.due = ['a'];
  tick(MINUTE);
  assert.deepEqual(seen.events, []);
  state.ready = true;
  clock.pageLoaded();
  assert.deepEqual(seen.events, [['schedule-due', 'a']]);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
/** The check in flight answers. */
async function answer(seen, news) {
  seen.answers.shift()(news);
  await flush();
}

test('a task with a condition starts only when its check finds news, and the start is counted then', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['c-a', 'b'];
  tick(MINUTE);
  assert.deepEqual(seen.events, [['schedule-due', 'b']], 'one without a condition goes at once');
  assert.deepEqual(seen.checks, ['c-a']);
  await answer(seen, null);
  assert.equal(seen.events.length, 1);
  assert.deepEqual(seen.started, []);
  tick(MINUTE);
  await answer(seen, 'new commits');
  assert.deepEqual(seen.events.at(-1), ['schedule-due', 'c-a']);
  assert.deepEqual(seen.started, [['c-a', 'new commits']]);
});

test('one check of a task is in flight at a time', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['c-a'];
  tick(MINUTE);
  tick(MINUTE);
  assert.deepEqual(seen.checks, ['c-a']);
  await answer(seen, 'new commits');
  assert.equal(seen.events.length, 1);
  tick(MINUTE);
  assert.deepEqual(seen.checks, ['c-a', 'c-a'], 'and the next one comes after it');
});

test('a task that is caught up at the opening is checked the same way', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.missed = ['c-m'];
  tick(20 * 1000);
  assert.deepEqual(seen.events, []);
  await answer(seen, 'new commits');
  assert.deepEqual(seen.events, [['schedule-due', 'c-m']]);
});

test('a page that leaves during the check keeps the task, which is checked again when it is back', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['c-a'];
  tick(MINUTE);
  clock.pageLeft();
  await answer(seen, 'new commits');
  assert.deepEqual([seen.events, seen.started], [[], []]);
  clock.pageLoaded();
  assert.deepEqual(seen.checks, ['c-a', 'c-a']);
  await answer(seen, 'new commits');
  assert.deepEqual(seen.events, [['schedule-due', 'c-a']]);
});

test('a task deleted or paused during its check does not start, and a paused one is not checked', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.due = ['c-a', 'c-b'];
  tick(MINUTE);
  state.gone.add('c-a');
  state.paused.add('c-b');
  await answer(seen, 'new commits');
  await answer(seen, 'new commits');
  assert.deepEqual([seen.events, seen.started], [[], []]);
  state.gone.clear();
  state.due = ['c-b'];
  tick(MINUTE);
  assert.equal(seen.checks.length, 2);
});

test('a check that fails is logged, and the task is checked again at its next time', async (t) => {
  const { clock, state, seen, tick } = setup(t);
  clock.start();
  state.checkError = new Error('broken');
  state.due = ['c-a'];
  tick(MINUTE);
  await flush();
  assert.ok(seen.lines.some(([level, text]) => level === 'error' && text === '[schedule] checking c-a failed'));
  tick(MINUTE);
  assert.equal(seen.checks.length, 2);
});
