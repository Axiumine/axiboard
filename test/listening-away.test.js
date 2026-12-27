// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nobody in front of the microphone, where the system does not say so: it is asked while the microphone is open.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { AwayWatch } = require(srcPaths.file('src/main/listening/away-watch'));

/** A screen that is locked when `screen.isLocked` says so, and five seconds of the clock at a time. */
function setUp(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const screen = { isLocked: false, asked: 0 };
  const told = [];
  const watch = new AwayWatch({
    everyMs: 5000,
    isAway: async () => {
      screen.asked += 1;
      return screen.isLocked;
    },
    onChange: (isLocked) => {
      told.push(isLocked);
    },
  });
  const pass = async () => {
    t.mock.timers.tick(5000);
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
  };
  return { watch, screen, told, pass };
}

test('it is asked only while the microphone is open', async (t) => {
  const { watch, screen, told, pass } = setUp(t);
  await pass();
  assert.equal(screen.asked, 0);
  watch.follow(true);
  watch.follow(true);
  await pass();
  await pass();
  assert.deepEqual([screen.asked, told], [2, []]);
  watch.follow(false);
  await pass();
  await pass();
  assert.equal(screen.asked, 2);
});

test('a screen that is locked is told once, and looked at until it is unlocked, though the microphone is closed', async (t) => {
  const { watch, screen, told, pass } = setUp(t);
  watch.follow(true);
  screen.isLocked = true;
  await pass();
  watch.follow(false);
  await pass();
  assert.deepEqual(told, [true]);
  screen.isLocked = false;
  await pass();
  assert.deepEqual(told, [true, false]);
  const { asked } = screen;
  await pass();
  assert.equal(screen.asked, asked);
});

test('a microphone that is opened again while it is so is told again: it must close again', async (t) => {
  const { watch, screen, told, pass } = setUp(t);
  watch.follow(true);
  screen.isLocked = true;
  await pass();
  watch.follow(false);
  watch.follow(true);
  await pass();
  assert.deepEqual(told, [true, true]);
});

test('at the end of the app it asks no more, and says nothing of what it had asked', async (t) => {
  const { watch, screen, told, pass } = setUp(t);
  watch.follow(true);
  screen.isLocked = true;
  t.mock.timers.tick(5000);
  watch.stop();
  await pass();
  await pass();
  assert.deepEqual([screen.asked, told], [1, []]);
});
