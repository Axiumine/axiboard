// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// How a step on the screen lets go of the mouse and the keyboard: whatever ends
// or pauses it takes back what the hands were let do, and going on is a new
// permit, for the time that is left.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { knowing: controlled, next, typed, until } = require('../testing/screen-control');
const { settled } = require('../testing/reasoning');

/** What does not end as it should fails, and does not wait for ever. */
const SOON = { timeout: 5000 };
const permits = (world) => world.did.filter(([what]) => what === 'begin').map(([, { seconds }]) => seconds);
/** It thinks, and never comes to an answer, with the hands at the mouse. */
async function atWork(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = Object.assign(controlled({ answers: [next(), next()] }), { onThink: () => new Promise(() => {}) });
  t.after(world.stop);
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'thinking');
  assert.equal(world.did.at(-1)[0], 'begin');
  return { world, ended };
}

for (const [what, end, how] of [
  [
    "the user's stop",
    (world) => {
      world.stop();
    },
    /cancelled/,
  ],
  [
    'the switch in the settings',
    (world) => {
      world.isOn = false;
      world.control.pause('screen');
    },
    /turned off/,
  ],
  [
    'the end of its time',
    (world) => {
      world.pass(15 * 60_000);
    },
    /15 minutes for this step are over\. Try again gives it 15 more/,
  ],
]) {
  test(`${what} ends it, and takes the permit back`, SOON, async (t) => {
    const { world, ended } = await atWork(t);
    end(world);
    t.mock.timers.tick(500);
    assert.match(await ended, how);
    assert.deepEqual([world.did.slice(-2), world.control.now(), world.acts()], [[['stop'], ['end']], null, []]);
  });
}

for (const [what, pause] of [
  [
    'a pause of the plan',
    (world) => {
      world.plans.pause();
    },
  ],
  [
    'a hand on the mouse',
    (world) => {
      world.control.touched();
    },
  ],
  [
    'the lock, the sleep or the stop keys',
    (world) => {
      world.control.pause('screen');
    },
  ],
  [
    'a frame that cannot be seen',
    (world) => {
      world.isSeen = false;
    },
  ],
]) {
  test(`${what} takes the permit back, and going on is a new one for the time that is left`, SOON, async (t) => {
    const { world, ended } = await atWork(t);
    pause(world);
    t.mock.timers.tick(500);
    await until(() => world.control.now()?.doing === 'paused');
    assert.deepEqual(world.did.slice(-2), [['stop'], ['end']]);
    world.pass(5 * 60_000);
    Object.assign(world, { isSeen: true, onThink: () => {} });
    world.plans.resume();
    assert.equal(await ended, '');
    const [first, second] = permits(world);
    assert.deepEqual([permits(world).length, first], [2, 900]);
    assert.ok(second <= 600 && second > 590, `${second} seconds`);
    assert.deepEqual(world.did.at(-1), ['end']);
  });
}

test('a computer that slept past the time finds it over as it wakes, though one clock stood still', SOON, async (t) => {
  const { world, ended } = await atWork(t);
  world.control.pause('screen');
  world.wall += 16 * 60_000;
  t.mock.timers.tick(500);
  assert.match(await ended, /15 minutes for this step are over\. Try again gives it 15 more/);
  assert.equal(permits(world).length, 1);
});

test('turned off while it is paused it ends as well, within half a second, whoever tells of it or not', SOON, async (t) => {
  const { world, ended } = await atWork(t);
  world.plans.pause();
  world.isOn = false;
  t.mock.timers.tick(500);
  assert.match(await ended, /turned off/);
});

test('what was not begun when a pause came is simply not done: it is done again without a question', SOON, async (t) => {
  const sends = next({ act: 'keys', keys: 'enter', target: 'the field' });
  const world = controlled({ does: ['publishes'], answers: [sends, sends] });
  t.after(world.stop);
  world.came = 0;
  world.onAct = () => {
    if (world.acts().length === 1) world.plans.pause();
    return settled();
  };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  world.plans.resume();
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 2);
  assert.match(world.asked[1].user, /press|keys "the field": not done: it was stopped before it began/);
  assert.doesNotMatch(world.asked[1].user, /may be done already/);
});

test('another window that came before the act began is in the way, and nothing is half done', SOON, async () => {
  const world = controlled({ answers: [typed, typed] });
  world.act = () => (world.acts().length === 1 ? { done: false, why: 'other', did: 0 } : { done: true });
  assert.equal(await world.run(), '');
  assert.match(world.asked[1].user, /not done: another window was in the way/);
});

test('tried again at once, it waits to know how far the act came that the stop cut short', SOON, async () => {
  const world = controlled({ answers: [typed] });
  let tell = () => {};
  world.onAct = () =>
    new Promise((go) => {
      tell = go;
    });
  const { control, approved } = world;
  const first = new AbortController();
  const ended = control.carryOut(approved, first.signal).catch(({ message }) => message);
  await until(() => world.acts().length === 1);
  // These hands take a moment to say it.
  const { ends } = world;
  world.ends = null;
  first.abort();
  assert.match(await ended, /cancelled/);
  const again = world.run();
  for (let turn = 0; turn < 5; turn++) await settled();
  assert.equal(world.asked.length, 1);
  ends({ done: false, why: 'stopped', did: 1 });
  assert.equal(await again, '');
  assert.match(world.asked[1].user, /type "the cell B2": interrupted, and some of it may be done already/);
  tell();
});

test("an app that does not say what the keys would go to is no pause of the user's: it is tried again, and whoever thinks is told", SOON, async () => {
  const world = controlled({ answers: [typed, typed] });
  world.act = () => (world.acts().length === 1 ? { done: false, why: 'silent', did: 0 } : { done: true });
  assert.equal(await world.run(), '');
  assert.equal(world.acts().length, 2);
  assert.match(world.asked[1].user, /did not say what the keys would go to; it may be busy, so try once more/);
});

test('one that never says it ends the step, and the user reads that it does not answer', SOON, async () => {
  const world = controlled({ answers: Array.from({ length: 20 }, () => typed) });
  world.act = () => ({ done: false, why: 'silent', did: 0 });
  assert.match(await world.run(), /or the app does not answer/);
});
