// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/schedule-clock.ts with a start that must wait (the quota reserve, the agent's limit, the preflight): what
// is tried again, what is dropped, and what changed while the answer was read.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createScheduleClock } = require(paths.file('src/main/app/schedule-clock.ts'));

const MINUTE = 60_000;

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  const state = { ready: true, due: [], missed: [], paused: new Set(), gone: new Set(), tasks: {}, why: null, conditional: false };
  const seen = { emitted: [], lines: [], errors: [], asks: [] };
  const task = (id) => (state.tasks[id] ??= { every: id.startsWith('once') ? 'once' : 'day' });
  const clock = createScheduleClock({
    projects: {
      dueSchedules: () => state.due,
      missedSchedules: () => state.missed,
      resolveScheduleLaunch: (id) => (state.gone.has(id) ? { error: 'Schedule not found' } : { schedule: { name: id, condition: state.conditional ? {} : null, ...task(id) } }),
    },
    isBusy: () => false,
    pausedReason: (id) => (state.paused.has(id) ? 'off' : null),
    // state.why: what every ask answers; a function takes over the answer.
    held: (id) => {
      seen.asks.push(id);
      if (typeof state.why === 'function') return state.why(id);
      return state.why === null ? null : Promise.resolve(state.why);
    },
    watch: { check: async () => 'news', started: () => {} },
    emit: (channel, launch) => seen.emitted.push(launch.schedule.name),
    windowReady: () => state.ready,
    log: { info: (line) => seen.lines.push(line), warn: () => {}, error: (...args) => seen.errors.push(args[0]) },
  });
  clock.pageLoaded();
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };
  const tick = async (ms = MINUTE) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  return { clock, state, seen, tick, settle };
}

/** A clock that has had its catch-up and one tick, with the task held. */
async function heldBy(t, id, { missed = false } = {}) {
  const h = setup(t);
  h.state.why = 'quota is used';
  if (missed) h.state.missed = [id];
  h.clock.start();
  if (missed) await h.tick(20_000);
  else h.state.due = [id];
  await h.tick(missed ? MINUTE - 20_000 : MINUTE);
  h.state.due = [];
  return h;
}

test('a one-shot that is held is asked again at each minute, its reason logged once, and starts once', async (t) => {
  const h = await heldBy(t, 'once-a');
  await h.tick();
  assert.deepEqual([h.seen.emitted, h.seen.asks.length], [[], 2]);
  assert.equal(h.seen.lines.filter((line) => line === '[schedule] due, not started: once-a: quota is used').length, 1);
  h.state.why = 'another reason';
  await h.tick();
  assert.equal(h.seen.lines.filter((line) => line.includes('another reason')).length, 1);
  h.state.why = '';
  await h.tick();
  await h.tick();
  assert.deepEqual([h.seen.emitted, h.seen.asks.length], [['once-a'], 4]);
});

test('a caught-up run that is held waits too, and starts when nothing holds it any more, reserve switched off included', async (t) => {
  const h = await heldBy(t, 'a', { missed: true });
  assert.deepEqual(h.seen.emitted, []);
  h.state.why = null;
  await h.tick();
  await h.tick();
  assert.deepEqual(h.seen.emitted, ['a']);
});

test('a recurring run held at its own time waits for its next time, not for the next minute', async (t) => {
  const h = await heldBy(t, 'a');
  h.state.why = '';
  await h.tick();
  assert.deepEqual([h.seen.emitted, h.seen.asks.length], [[], 1]);
});

test('a held start is forgotten when the task is paused, deleted, run or moved meanwhile', async (t) => {
  for (const change of [(state) => state.paused.add('once-a'), (state) => state.gone.add('once-a'), (state) => (state.tasks['once-a'].lastRunAt = 'now'), (state) => (state.tasks['once-a'].runAt = 'later')]) {
    const h = await heldBy(t, 'once-a');
    change(h.state);
    h.state.why = '';
    await h.tick();
    h.state.paused.clear();
    h.state.gone.clear();
    await h.tick();
    assert.deepEqual(h.seen.emitted, []);
    t.mock.timers.reset();
  }
});

test('a held start is not asked about while the page is not there, and is once it is back', async (t) => {
  const h = await heldBy(t, 'once-a');
  h.clock.pageLeft();
  h.state.why = '';
  await h.tick();
  assert.equal(h.seen.asks.length, 1);
  h.clock.pageLoaded();
  await h.tick();
  assert.deepEqual(h.seen.emitted, ['once-a']);
});

test('the page that goes while the answer is read keeps the start for when it is back', async (t) => {
  const h = setup(t);
  let answer;
  h.state.why = () => new Promise((resolve) => (answer = resolve));
  h.clock.start();
  h.state.due = ['a'];
  await h.tick();
  h.state.due = [];
  h.state.ready = false;
  answer(null);
  await h.settle();
  assert.deepEqual(h.seen.emitted, []);
  h.state.ready = true;
  h.state.why = null;
  h.clock.pageLoaded();
  assert.deepEqual(h.seen.emitted, ['a']);
});

test('a task paused or deleted while the answer is read does not start', async (t) => {
  for (const change of ['paused', 'gone']) {
    const h = setup(t);
    let answer;
    h.state.why = () => new Promise((resolve) => (answer = resolve));
    h.clock.start();
    h.state.due = ['a'];
    await h.tick();
    h.state[change].add('a');
    answer(null);
    await h.settle();
    assert.deepEqual(h.seen.emitted, [], change);
    t.mock.timers.reset();
  }
});

test('while an answer is slow the task is not asked about again, so that it starts once', async (t) => {
  const h = setup(t);
  const answers = [];
  h.state.why = () => new Promise((resolve) => answers.push(resolve));
  h.clock.start();
  h.state.due = ['once-a'];
  await h.tick();
  await h.tick();
  assert.equal(answers.length, 1);
  answers[0](null);
  await h.settle();
  assert.deepEqual(h.seen.emitted, ['once-a']);
});

test('a caught-up run that comes due again in the minute it is freed starts once', async (t) => {
  const h = await heldBy(t, 'a', { missed: true });
  h.state.why = null;
  h.state.due = ['a'];
  await h.tick();
  h.state.due = [];
  await h.tick();
  assert.deepEqual(h.seen.emitted, ['a']);
});

test('a caught-up run held again at its next time is still waited for', async (t) => {
  const h = await heldBy(t, 'a', { missed: true });
  h.state.due = ['a'];
  await h.tick();
  h.state.due = [];
  h.state.why = '';
  await h.tick();
  assert.deepEqual(h.seen.emitted, ['a']);
});

test('a task with a condition is checked only after it is no longer held, and an ask that fails is logged and asked again', async (t) => {
  const h = setup(t);
  h.state.conditional = true;
  h.state.why = () => Promise.reject(new Error('no usage'));
  h.clock.start();
  h.state.due = ['a'];
  await h.tick();
  assert.deepEqual(h.seen.errors, ['[schedule] launching a failed']);
  h.state.why = '';
  await h.tick();
  assert.deepEqual(h.seen.emitted, ['a']);
});

test('a task given another time while the answer is read does not start at the old one', async (t) => {
  const h = setup(t);
  let answer;
  h.state.why = () => new Promise((resolve) => (answer = resolve));
  h.clock.start();
  h.state.due = ['once-a'];
  await h.tick();
  h.state.tasks['once-a'].runAt = 'tomorrow';
  answer(null);
  await h.settle();
  assert.deepEqual(h.seen.emitted, []);
});
