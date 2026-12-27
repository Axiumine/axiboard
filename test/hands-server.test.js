// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the process of the hands answers (src/main/hands/hand-server.ts), a line
// at a time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const srcPaths = require('../testing/paths');
const { fakeHands, NUMBERS } = require('../testing/fake-hands');

const { HandServer, linesOf, WATCH_MS } = require(srcPaths.file('src/main/hands/hand-server'));

const PERMIT = { apps: ['Numbers'], seconds: 900 };
const ON = { id: '7', app: 'Numbers' };
const settled = async () => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

function serving(t, { fails = false } = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { world, native, pause } = fakeHands();
  t.mock.method(performance, 'now', () => world.now);
  t.mock.method(os, 'uptime', () => world.now / 1000);
  const said = [];
  const server = new HandServer({
    open: ({ lends, holds }) => {
      if (fails) throw new Error('There is no X11 display');
      const { ready, press } = native;
      native.press = (button, down, at) => {
        holds(down ? [{ button, window: '7', isDrag: false }] : []);
        press(button, down, at);
      };
      native.ready = (letters) => {
        lends([...letters].map((letter, at) => ({ code: 103 + at, letter })));
        return ready(letters);
      };
      return native;
    },
    ours: [1],
    say: (message) => {
      said.push(message);
    },
    pause,
  });
  let id = 0;
  const ask = (message) => {
    id += 1;
    server.hear(JSON.stringify({ id, ...message }));
  };
  const watch = (ms) => {
    for (let turn = 0; turn * WATCH_MS < ms; turn += 1) {
      world.now += WATCH_MS;
      t.mock.timers.tick(WATCH_MS);
    }
  };
  const touches = () => said.filter(({ event }) => event === 'touched').length;
  return { world, server, said, ask, watch, touches };
}

test('each question is answered in its turn, and it says which keys it is about to lend', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'under', at: { x: 1, y: 2 } });
  ask({ do: 'front' });
  ask({ do: 'raise', window: '7' });
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'type', text: 'a' }, on: ON });
  await settled();
  assert.deepEqual(said, [{ id: 1, target: NUMBERS }, { id: 2, target: NUMBERS }, { id: 3 }, { id: 4 }, { event: 'lends', lent: [{ code: 103, letter: 'a' }] }, { id: 5, done: { done: true } }]);
  assert.deepEqual(world.log, ['raise 7', 'ready a', '"a"']);
});

test('nothing is done before it is allowed to', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'act', act: { act: 'type', text: 'a' }, on: ON });
  await settled();
  assert.deepEqual(said.at(-1), { id: 1, done: { done: false, why: 'stopped', did: 0 } });
  assert.deepEqual(world.log, []);
});

test('a stop takes back the permit and all that was asked for before it, even when none of it began: only a new permit starts again', async (t) => {
  const { said, ask, world } = serving(t);
  const type = (text) => ({ do: 'act', act: { act: 'type', text }, on: ON });
  for (const asked of [{ do: 'begin', permit: PERMIT }, type('abc'), { do: 'stop' }, type('d'), { do: 'begin', permit: PERMIT }, type('e'), { do: 'stop' }]) ask(asked);
  await settled();
  const stopped = { done: false, why: 'stopped', did: 0 };
  assert.deepEqual(said, [{ id: 1 }, { id: 2, done: stopped }, { id: 3 }, { id: 4, done: stopped }, { id: 5 }, { id: 6, done: stopped }, { id: 7 }]);
  ask(type('f'));
  ask({ do: 'begin', permit: PERMIT });
  ask(type('g'));
  await settled();
  assert.deepEqual(
    said
      .filter(({ done }) => done)
      .slice(-2)
      .map(({ done }) => done),
    [stopped, { done: true }],
  );
  assert.deepEqual(world.log, ['ready g', '"g"']);
});

test('it tells how often the clipboard changed, and never what is in it', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'copies' });
  world.copies = null;
  ask({ do: 'copies' });
  await settled();
  assert.deepEqual(said, [
    { id: 1, copies: 5 },
    { id: 2, copies: null },
  ]);
});

test('what only looks does not wait for the act that goes on', async (t) => {
  const { said, ask, world } = serving(t);
  ask({ do: 'begin', permit: PERMIT });
  world.onDo = (what) => {
    if (what === '"a"') {
      ask({ do: 'under', at: { x: 1, y: 2 } });
      ask({ do: 'raise', window: '7' });
    }
  };
  ask({ do: 'act', act: { act: 'type', text: 'ab' }, on: ON });
  await settled();
  assert.deepEqual(
    said.filter(({ id }) => id).map(({ id }) => id),
    [1, 3, 2, 4],
  );
});

test('a stop ends what is being done too', async (t) => {
  const { said, ask, world } = serving(t);
  world.onDo = (what) => {
    if (what === '"b"') ask({ do: 'stop' });
  };
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'type', text: 'abc' }, on: ON });
  await settled();
  assert.deepEqual(
    said.find(({ id }) => id === 2),
    { id: 2, done: { done: false, why: 'stopped', did: 2 } },
  );
});

test('when the system has no hands to give, each question is answered with why', async (t) => {
  const { said, ask } = serving(t, { fails: true });
  ask({ do: 'front' });
  ask({ do: 'begin', permit: PERMIT });
  await settled();
  assert.deepEqual(
    said,
    [1, 2].map((id) => ({ id, error: 'There is no X11 display' })),
  );
});

test('from its beginning it says when somebody is at the mouse, once in a tenth of a second, and not for what came before', async (t) => {
  const { ask, world, watch, touches } = serving(t);
  world.touches = 3;
  ask({ do: 'begin', permit: PERMIT });
  await settled();
  watch(100);
  assert.equal(touches(), 0);
  for (let turn = 0; turn < 5; turn += 1) {
    world.touches = 1;
    watch(WATCH_MS);
  }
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
  world.onDo = (what) => {
    if (what === '"a"') {
      world.touches = 1;
      watch(50);
    }
  };
  ask({ do: 'act', act: { act: 'type', text: 'ab' }, on: ON });
  await settled();
  assert.deepEqual([said.at(-1), touches()], [{ id: 2, done: { done: false, why: 'user', did: 1 } }, 0]);
  world.onDo = (what) => {
    if (what === '"b"') {
      world.late = 1;
      world.touches = 0;
    }
  };
  world.onPause = (ms) => {
    if (ms === 5) world.touches = 1;
  };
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
  ask({ do: 'let-go', key: 'enter', lent: [{ code: 103, letter: '€' }] });
  ask({ do: 'let-go', key: null, lent: [] });
  await settled();
  assert.deepEqual(world.log, ['enter up', 'let go 103 €', 'let go']);
  world.onDo = (what) => {
    if (what === 'enter up') throw new Error('no such key');
  };
  ask({ do: 'let-go', key: 'enter', lent: [] });
  await settled();
  assert.deepEqual(world.log.slice(-2), ['enter up', 'let go'], 'the key is one thing, and all the rest another');
  assert.deepEqual(said.at(-1), { id: 3 });
});

test('it says what it holds before it does, for the one that would have to let go in its place', async (t) => {
  const { said, ask, world } = serving(t);
  const at = [];
  world.onDo = (what) => {
    if (what === 'left down') at.push(said.length);
  };
  ask({ do: 'begin', permit: PERMIT });
  ask({ do: 'act', act: { act: 'click', at: { x: 3, y: 4 }, button: 'left', times: 1 }, on: ON });
  await settled();
  const down = said.findIndex(({ held }) => held?.length === 1);
  assert.deepEqual([said[down], at], [{ event: 'holds', held: [{ button: 'left', window: '7', isDrag: false }] }, [down + 1]]);
  assert.deepEqual(said.at(-2), { event: 'holds', held: [] });
});

test('while the system lets nothing go up it does not end: it says so once, and tries again until all is up', async (t) => {
  const { said, server, ask, world } = serving(t);
  ask({ do: 'front' });
  await settled();
  world.stuck = 3;
  await server.end();
  assert.deepEqual(said.slice(1), [{ event: 'waits' }]);
  assert.deepEqual(world.log, ['let go', 'let go', 'let go', 'let go']);
  assert.ok(world.now >= 100, 'with a breath between one try and the next');
});

test('what is no question is an error, without what it said', (t) => {
  const { server } = serving(t);
  assert.throws(
    () => {
      server.hear('{"text":"secret"}');
    },
    (err) => /Not a question: text/.test(err.message) && !/secret/.test(err.message),
  );
  assert.throws(() => {
    server.hear('3');
  }, /Not a question/);
});

test('lines come whole, however they are cut', () => {
  const lines = [];
  const read = linesOf((line) => {
    lines.push(line);
  });
  for (const chunk of ['on', 'e\ntwo\nth', 'ree', '\n']) read(chunk);
  assert.deepEqual(lines, ['one', 'two', 'three']);
});
