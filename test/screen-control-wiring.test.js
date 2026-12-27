// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The mouse and the keyboard for a step of the voice's plan, put together with
// the app (src/main/app/screen-control-wiring.ts): the voice is the real one,
// and the windows, the hands and the microphone are made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { next } = require('../testing/screen-control');
const { using } = require('./helpers/screen-control-wiring-world');

const HEARS = { mode: 'always', isHearing: true, problem: null };

test("a step of the plan is done on the screen, after the user's yes, with its frame, its keys and the words that stop it", async (t) => {
  const world = using(t);
  await world.start();
  assert.deepEqual([world.question().title, world.keysFor, world.hear], ['Let Axiboard use "Numbers" for 15 minutes?', [true], null], 'the microphone still hears a yes');
  assert.deepEqual(
    world
      .question()
      .details.slice(-2)
      .map(({ value }) => value),
    ['Touch the mouse or the keyboard or press ⌃⇧⌫.', 'Click Stop in the small window that shows what Axiboard does. It ends the whole plan.'],
  );
  assert.match(world.question().details.at(-4).value, /^Before each click/);
  await world.yes();
  assert.notEqual(world.hear, null);
  assert.equal(world.windows[0].told[1].app, 'Numbers');
  await world.doIt();
  await world.until(() => world.plans.current().state === 'done');
  assert.equal(world.acts(), 1);
  assert.deepEqual([world.keysFor, world.hear, world.windows[0].isGone, world.isUsed()], [[true, false], null, true, false]);
  assert.deepEqual(
    world.app.changes
      .of('user:voice')
      .filter(({ tool }) => tool === 'screen')
      .map(({ op, targetId }) => [op, targetId])
      .sort(),
    [
      ['click', 'Numbers'],
      ['look', 'Numbers'],
      ['look', 'Numbers'],
    ],
    'it looks anew after its question',
  );
});

test('a key that is a shortcut of Axiboard is not pressed, and any other is', async (t) => {
  for (const [shortcuts, times] of [
    [['down'], 0],
    [['up'], 1],
  ]) {
    const world = using(t, { answers: [next({ act: 'keys', keys: 'down', target: 'the table' })] });
    world.shortcuts = shortcuts;
    await world.allowed();
    await world.until(() => world.plans.current().state === 'done' || world.made.control.now()?.why === 'sure');
    if (world.made.control.now()?.why === 'sure') {
      await world.doIt();
      await world.until(() => world.plans.current().state === 'done');
    }
    assert.equal(world.acts(), times);
    t.mock.reset();
  }
});

test('the question says "stop" only when somebody listens, and no key that another program has', async (t) => {
  const world = using(t, { keys: null });
  world.listens(HEARS);
  await world.start();
  assert.deepEqual(
    world
      .question()
      .details.slice(-2)
      .map(({ value }) => value),
    ['Touch the mouse or the keyboard or say “pause”.', 'Say “stop”, or click Stop in the small window that shows what Axiboard does. It ends the whole plan.'],
  );
});
