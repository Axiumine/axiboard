// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When an Overview asks for its sources (shared/src/overview/source-store.ts, and the paces of sources.ts): once for all
// the widgets that need one, only while it is in sight, each at its pace, and never with a late answer of before.
const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const { SourceStore, SourceStores, tickOf } = require('../shared/src/overview/source-store');
const Sources = require('../shared/src/overview/sources');
const { NOW } = require('../testing/overview-rig');

const SECOND = 1000;
const MINUTE = 60 * SECOND;

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
afterEach(() => mock.timers.reset());
const wait = (ms) => mock.timers.tick(ms);
/** Until every promise that can go on has. */
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A computer that answers when the test says, and what it was asked: “plan”, “plan!” when forced. */
function computer() {
  const asked = [];
  const open = [];
  const state = { isInSight: true };
  const reader = {
    ask: (projectId, name, force) =>
      new Promise((resolve, reject) => {
        asked.push(`${name}${force ? '!' : ''}`);
        open.push({ projectId, name, resolve, reject });
      }),
    isInSight: () => state.isInSight,
    textIn: (error) => error.message,
  };
  const take = () => {
    const calls = asked.join(' ');
    asked.length = 0;
    return calls;
  };
  const next = (name) =>
    open.splice(
      open.findIndex((one) => one.name === name),
      1,
    )[0];
  return {
    state,
    reader,
    take,
    /** Answers the oldest question about `name`. */
    answer: async (name, value) => {
      next(name).resolve(value === null ? null : { state: 'ready', value, readAt: Date.now() });
      await settled();
    },
    fail: async (name, message) => {
      next(name).reject(new Error(message));
      await settled();
    },
    /** Answers every question there is. */
    answerAll: async (value = 1) => {
      open.splice(0).forEach(({ resolve }) => resolve({ state: 'ready', value, readAt: Date.now() }));
      await settled();
    },
    projects: () => open.map(({ projectId }) => projectId),
  };
}

const [ONE, OTHER] = [Symbol('one'), Symbol('other')];

/** A store that has already read `names`, on screen for one viewer. */
async function opened(names, there = computer()) {
  const store = new SourceStore('shop', there.reader);
  store.show(ONE, names);
  await there.answerAll();
  there.take();
  return { store, there };
}

test('each source on screen is asked for once, however many widgets and viewers need it', async () => {
  const there = computer();
  const store = new SourceStore('shop', there.reader);
  assert.deepEqual(store.answers(), {});
  store.show(ONE, ['plan', 'pulls', 'plan']);
  store.show(OTHER, ['plan', 'git']);
  assert.equal(there.take(), 'plan pulls git');
  assert.deepEqual(there.projects(), ['shop', 'shop', 'shop']);
  await there.answer('plan', 7);
  assert.deepEqual(store.answers(), { plan: { state: 'ready', value: 7, readAt: NOW } });
  await there.answerAll();
  store.tick();
  assert.equal(there.take(), '');
});

test('who listens hears every answer, until it stops', async () => {
  const there = computer();
  const store = new SourceStore('shop', there.reader);
  let heard = 0;
  assert.equal(store.isInUse, false);
  const stop = store.subscribe(() => {
    heard++;
  });
  assert.equal(store.isInUse, true);
  store.show(ONE, ['plan', 'git']);
  await there.answer('plan', 1);
  assert.equal(heard, 1);
  stop();
  await there.answer('git', 1);
  assert.equal(heard, 1);
  store.leave(ONE);
  assert.equal(store.isInUse, false);
});

test('a source that comes back on screen is asked for when it is older than a minute, and is told as earlier until then', async () => {
  const { store, there } = await opened(['plan', 'waiting']);
  store.show(OTHER, ['plan']);
  store.show(ONE, []);
  wait(MINUTE);
  store.show(ONE, ['waiting']);
  assert.equal(there.take(), '', 'a minute old is still good');
  store.show(ONE, []);
  wait(1);
  store.show(ONE, ['waiting', 'plan']);
  assert.equal(there.take(), 'waiting', 'the plan never left the screen');
  assert.equal(store.answers().waiting.isEarlier, true);
  assert.equal(store.answers().plan.isEarlier, undefined);
  await there.answer('waiting', 2);
  assert.deepEqual(store.answers().waiting, { state: 'ready', value: 2, readAt: NOW + MINUTE + 1 });
});

test('after nobody looked for a while everything is asked for again, over what there was', async () => {
  const { store, there } = await opened(['plan', 'git']);
  store.leave(ONE);
  wait(SECOND);
  store.show(ONE, ['plan']);
  assert.equal(there.take(), 'plan');
  assert.deepEqual(store.answers().plan, { state: 'ready', value: 1, readAt: NOW, isEarlier: true });
  store.show(ONE, ['plan', 'git']);
  assert.equal(there.take(), 'git');
});

test('what changed is asked for again at once on screen, else when it comes there', async () => {
  const { store, there } = await opened(['plan', 'waiting']);
  store.show(ONE, ['plan']);
  store.changed(['plan', 'waiting', 'tasks']);
  assert.equal(there.take(), 'plan');
  assert.equal(store.answers().plan.isEarlier, undefined, 'it is about to be replaced: no time is told');
  store.show(ONE, ['plan', 'waiting']);
  assert.equal(there.take(), 'waiting');
});

test('what changes while it is read is read once more after', async () => {
  const there = computer();
  const store = new SourceStore('shop', there.reader);
  store.show(ONE, ['plan']);
  store.changed(['plan']);
  store.changed(['plan']);
  assert.equal(there.take(), 'plan');
  await there.answer('plan', 'before');
  assert.equal(there.take(), 'plan');
  await there.answer('plan', 'after');
  assert.deepEqual([there.take(), store.answers().plan.value], ['', 'after']);
});

test('out of sight nothing is asked; back in sight, what is older than a minute or changed is', async () => {
  const { store, there } = await opened(['plan', 'waiting', 'git']);
  there.state.isInSight = false;
  store.changed(['plan']);
  store.tick();
  store.show(ONE, ['plan', 'waiting', 'git', 'tasks']);
  assert.equal(there.take(), '');
  there.state.isInSight = true;
  store.back();
  assert.equal(there.take(), 'plan tasks');
  await there.answerAll();
  wait(MINUTE + 1);
  store.back();
  assert.equal(there.take(), 'plan waiting git tasks');
});

test('while it is in sight each source is asked for at its own pace', async () => {
  const paces = { processes: 15, git: 60, recent: 60, schedules: 60, cost: 60, pulls: 300, quota: 300, plan: null, activity: null };
  for (const [name, seconds] of Object.entries(paces)) {
    const { store, there } = await opened([name]);
    const asked = [];
    for (let second = 5; second <= 600; second += 5) {
      wait(5 * SECOND);
      store.tick();
      if (there.take()) asked.push(second);
      await there.answerAll();
    }
    const every = asked.map((second, i) => second - (asked[i - 1] ?? 0));
    // A watched repository is asked for a little before its watch ends.
    const wanted = name === 'git' ? 50 : seconds;
    assert.deepEqual([...new Set(every)], seconds === null ? [] : [wanted], name);
    mock.timers.setTime(NOW);
  }
});

test('the timer goes at the pace of the source that is read most often, and a minute at most', () => {
  assert.equal(tickOf([]), MINUTE);
  assert.equal(tickOf(['plan', 'pulls']), MINUTE);
  assert.equal(tickOf(['pulls', 'processes', 'git']), 15 * SECOND);
});

test('the paces are those of the design: the network every five minutes, what no event tells every minute', () => {
  const { SOURCE_KINDS, paceOf, WATCHED_SOURCES } = Sources;
  for (const [name, kind] of Object.entries(SOURCE_KINDS)) {
    if (kind === 'network') assert.equal(paceOf(name), 5 * MINUTE, name);
    else if (WATCHED_SOURCES.has(name)) assert.equal(paceOf(name), MINUTE, name);
  }
  assert.deepEqual([...WATCHED_SOURCES], ['git', 'graph', 'worktrees', 'merged', 'days', 'hg']);
  assert.deepEqual(['plan', 'waiting', 'activity', 'queue'].map(paceOf), [Infinity, Infinity, Infinity, Infinity]);
});

test('a device gives up only after the longest a computer may take', () => {
  const { longestAnswerMs, READ_LIMIT_MS, HEAVY_AT_ONCE } = Sources;
  assert.equal(longestAnswerMs('now'), 2 * READ_LIMIT_MS.now);
  assert.equal(longestAnswerMs('network'), 2 * READ_LIMIT_MS.network);
  const heavy = Object.values(Sources.SOURCE_KINDS).filter((kind) => kind === 'heavy').length;
  assert.ok(longestAnswerMs('heavy') >= (1 + Math.ceil(heavy / HEAVY_AT_ONCE)) * READ_LIMIT_MS.heavy);
});

test('what the user asks to read again is forced, once the read in progress is over, and once for all who ask', async () => {
  const { store, there } = await opened(['plan']);
  const first = store.readAgain(['plan', 'git']);
  assert.equal(there.take(), 'plan! git!');
  const second = store.readAgain(['plan']);
  const third = store.readAgain(['plan']);
  store.changed(['plan']);
  assert.equal(there.take(), '');
  await there.answer('git', 1);
  await there.answer('plan', 'first');
  await first;
  assert.equal(there.take(), 'plan!', 'one more read for both, and for the change too');
  await there.answer('plan', 'second');
  await Promise.all([second, third]);
  assert.deepEqual([there.take(), store.answers().plan.value], ['', 'second']);
});

test('what fails keeps the last value with its time, and the reason of the last failure', async () => {
  const { store, there } = await opened(['plan', 'git']);
  wait(MINUTE);
  store.changed(['plan']);
  await there.fail('plan', 'No answer.');
  const last = { value: 1, readAt: NOW };
  assert.deepEqual(store.answers().plan, { state: 'error', message: 'No answer.', last });
  store.changed(['plan']);
  await there.fail('plan', 'Still none.');
  assert.deepEqual(store.answers().plan, { state: 'error', message: 'Still none.', last });
  store.show(ONE, ['tasks']);
  await there.fail('tasks', 'No answer.');
  assert.deepEqual(store.answers().tasks, { state: 'error', message: 'No answer.' });
});

test('when nobody could answer what there is stays, and it is asked for again as soon as somebody can', async () => {
  const { store, there } = await opened(['plan']);
  store.changed(['plan']);
  there.state.isInSight = false;
  await there.answer('plan', null);
  assert.equal(store.answers().plan.value, 1);
  there.take();
  there.state.isInSight = true;
  store.back();
  assert.equal(there.take(), 'plan');
});

test('after the connection was lost everything is asked for again, and told as earlier until then', async () => {
  const { store, there } = await opened(['plan', 'git']);
  store.reconnected();
  assert.equal(there.take(), 'plan git');
  assert.deepEqual([store.answers().plan.isEarlier, store.answers().git.isEarlier], [true, true]);
});

test('an answer of another computer that comes late is thrown away', async () => {
  const { store, there } = await opened(['plan']);
  store.changed(['plan']);
  const again = store.readAgain(['plan']);
  store.reset();
  assert.deepEqual(store.answers(), {});
  assert.equal(there.take(), 'plan plan', 'that of before, and the new one');
  await there.answer('plan', 'of the computer before');
  assert.deepEqual(store.answers(), {});
  await there.answer('plan', 'of this one');
  assert.equal(store.answers().plan.value, 'of this one');
  await there.answerAll('forced for the one before');
  await again;
  assert.equal(store.answers().plan.value, 'of this one');
});

test('the answers of six projects are kept, and those of one in use always', () => {
  const stores = new SourceStores(computer().reader);
  const first = stores.of('p0');
  first.subscribe(() => {});
  assert.equal(stores.of('p0'), first);
  for (let i = 1; i <= 7; i++) stores.of(`p${i}`);
  assert.equal(stores.known('p0'), first);
  assert.deepEqual(
    [1, 2, 7].map((i) => stores.known(`p${i}`) !== undefined),
    [false, true, true],
  );
  // Opened again it is the latest.
  stores.of('p2');
  stores.of('p8');
  assert.deepEqual(
    [2, 3].map((i) => stores.known(`p${i}`) !== undefined),
    [true, false],
  );
});

test('on another computer the projects in use are read again and the others forgotten', async () => {
  const there = computer();
  const stores = new SourceStores(there.reader);
  stores.of('shop').show(ONE, ['plan']);
  stores.of('api');
  await there.answerAll();
  there.take();
  stores.clear();
  assert.equal(stores.known('api'), undefined);
  assert.deepEqual([stores.known('shop').answers(), there.take()], [{}, 'plan']);
});
