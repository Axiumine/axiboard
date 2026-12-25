// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the process of the hands answers (src/main/hands/hand-server.ts), a line
// at a time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeHands, NUMBERS } = require('../testing/fake-hands');

const { HandServer, linesOf, WATCH_MS } = require(srcPaths.file('src/main/hands/hand-server'));

const PERMIT = { apps: ['Numbers'], seconds: 900 };
const ON = { id: '7', app: 'Numbers' };
const settled = async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); };

function serving(t, { fails = false } = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { world, native, pause } = fakeHands();
  t.mock.method(performance, 'now', () => world.now);
  const said = [];
  const server = new HandServer({
    open: () => {
      if (fails) throw new Error('There is no X11 display');
      return native;
    },
    ours: [1], say: (message) => { said.push(message); }, pause,
  });
  let id = 0;
  const ask = (message) => { id += 1; server.hear(JSON.stringify({ id, ...message })); };
  const watch = (ms) => { for (let turn = 0; turn * WATCH_MS < ms; turn += 1) { world.now += WATCH_MS; t.mock.timers.tick(WATCH_MS); } };
  const touches = () => said.filter(({ event }) => event === 'touched').length;
  return { world, server, said, ask, watch, touches };
}

test('it says which keys it lends, then answers each question in its turn', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'under', at: { x: 1, y: 2 } });
  ask({ do: 'front' });
  ask({ do: 'raise', window: '7' });
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'type', text: 'a' }, on: ON });
  await settled();
  assert.deepEqual(said, [{ event: 'ready', lends: [103, 104] }, { id: 1, target: NUMBERS }, { id: 2, target: NUMBERS }, { id: 3 }, { id: 4 }, { id: 5, done: { done: true } }]);
  assert.deepEqual(world.log, ['raise 7', 'ready a', '"a"']);
});

test('nothing is done before it is allowed to', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'act', act: { act: 'type', text: 'a' }, on: ON });
  await settled();
  assert.deepEqual(said.at(-1), { id: 1, done: { done: false, why: 'stopped', did: 0 } });
  assert.deepEqual(world.log, []);
});

test('a stop that comes right after an act, before it began, ends that act, and not the one that is asked for after it', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'front' });
  ask({ do: 'act', act: { act: 'type', text: 'abc' }, on: ON });
  ask({ do: 'stop' });
  ask({ do: 'act', act: { act: 'type', text: 'd' }, on: ON });
  await settled();
  assert.deepEqual(said.slice(-3), [{ id: 3, done: { done: false, why: 'stopped', did: 0 } }, { id: 4 }, { id: 5, done: { done: true } }]);
  assert.deepEqual(world.log, ['ready d', '"d"']);
});

test('a stop ends what is being done too', async (t) => {
  const { said, ask, world } = serving(t);
  world.onDo = (what) => { if (what === '"b"') ask({ do: 'stop' }); };
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'type', text: 'abc' }, on: ON });
  await settled();
  assert.deepEqual(said.find(({ id }) => id === 2), { id: 2, done: { done: false, why: 'stopped', did: 2 } });
});

test('when the system has no hands to give, each question is answered with why', async (t) => {
  const { said, ask } = serving(t, { fails: true });
  ask({ do: 'front' });
  ask({ do: 'begin', permit: PERMIT });
  await settled();
  assert.deepEqual(said, [1, 2].map(id => ({ id, error: 'There is no X11 display' })));
});

test('from its beginning it says when somebody is at the mouse, once in a tenth of a second, and not for what came before', async (t) => {
  const { ask, world, watch, touches } = serving(t);
  world.touches = 3;
  ask({ do: 'begin', permit: PERMIT });
  await settled();
  watch(100);
  assert.equal(touches(), 0);
  for (let turn = 0; turn < 5; turn += 1) { world.touches = 1; watch(WATCH_MS); }
  assert.equal(touches(), 1);
  watch(100);
  world.touches = 1;
  watch(WATCH_MS);
  assert.equal(touches(), 2);
  ask({ do: 'begin', permit: PERMIT });
  await settled();
  watch(200);
  world.touches = 1;
  watch(WATCH_MS);
  assert.equal(touches(), 3, 'one watch, however often it begins');
});

test('while an act goes on the act itself looks for that, and its answer says it', async (t) => {
  const { said, ask, world, watch, touches } = serving(t);
  ask({ do: 'begin', permit: PERMIT });
  world.onDo = (what) => { if (what === '"a"') { world.touches = 1; watch(50); } };
  ask({ do: 'act', act: { act: 'type', text: 'ab' }, on: ON });
  await settled();
  assert.deepEqual([said.at(-1), touches()], [{ id: 2, done: { done: false, why: 'user', did: 1 } }, 0]);
  world.onDo = (what) => { if (what === '"b"') { world.late = 1; world.touches = 0; } };
  world.onPause = (ms) => { if (ms === 5) world.touches = 1; };
  ask({ do: 'act', act: { act: 'type', text: 'b' }, on: ON });
  await settled();
  assert.deepEqual([said.at(-1), touches()], [{ id: 3, done: { done: true } }, 1], 'but right after one that is done it is told');
});

test('at the end of the app what goes on ends, all is let go of, and nobody is watched', async (t) => {
  const { said, server, ask, world, watch, touches } = serving(t);
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'type', text: 'abc' }, on: ON });
  await server.end();
  assert.deepEqual(said.at(-1), { id: 2, done: { done: false, why: 'stopped', did: 0 } });
  assert.deepEqual(world.log, ['let go']);
  world.touches = 1;
  watch(100);
  assert.equal(touches(), 0);
});

test('one that was asked nothing has nothing to let go of', async (t) => {
  const { server, world } = serving(t);
  await server.end();
  assert.deepEqual(world.log, []);
});

test('it lets go of what hands that are gone left down, and of the key they were pressing', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'let-go', key: 'enter' });
  ask({ do: 'let-go', key: null });
  await settled();
  assert.deepEqual(world.log, ['enter up', 'let go', 'let go']);
  assert.deepEqual(said.at(-1), { id: 2 });
});

test('what is no question is an error, without what it said', (t) => {
  const { server } = serving(t);
  assert.throws(() => { server.hear('{"text":"secret"}'); }, err => /Not a question: text/.test(err.message) && !/secret/.test(err.message));
  assert.throws(() => { server.hear('3'); }, /Not a question/);
});

test('lines come whole, however they are cut', () => {
  const lines = [];
  const read = linesOf((line) => { lines.push(line); });
  for (const chunk of ['on', 'e\ntwo\nth', 'ree', '\n']) read(chunk);
  assert.deepEqual(lines, ['one', 'two', 'three']);
});
