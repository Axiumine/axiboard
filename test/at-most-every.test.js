// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// at-most-every.ts: work that many events ask for, done at once and then once per rest.
const srcPaths = require('../testing/paths');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');

const { atMostEvery } = require(srcPaths.file('shared/src/at-most-every'));

const REST = 1000;

/** The work with a clock of its own; `fails` makes a run throw. */
function world(t) {
  const clock = mock.timers;
  clock.enable({ apis: ['setTimeout'] });
  t.after(() => clock.reset());
  const seen = { runs: 0, errors: [], fails: false };
  const work = atMostEvery({
    run: () => {
      seen.runs++;
      if (seen.fails) throw new Error('disk');
    },
    restMs: REST,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (timer) => clearTimeout(timer) },
    onError: (err) => seen.errors.push(err.message),
  });
  return { work, seen, pass: (ms) => clock.tick(ms) };
}

test('the first ask runs at once, and one with a rest behind it does too', (t) => {
  const { work, seen, pass } = world(t);
  work.ask();
  assert.equal(seen.runs, 1);
  pass(REST);
  assert.equal(seen.runs, 1, 'nobody asked meanwhile: nothing runs');
  work.ask();
  assert.equal(seen.runs, 2);
});

test('what is asked during the rest is one run at its end, and the rest starts again', (t) => {
  const { work, seen, pass } = world(t);
  for (let i = 0; i < 5; i++) work.ask();
  assert.equal(seen.runs, 1);
  pass(REST - 1);
  assert.equal(seen.runs, 1);
  pass(1);
  assert.equal(seen.runs, 2, 'the last change is never lost');
  work.ask();
  assert.equal(seen.runs, 2, 'the run at the end rests as well');
  pass(REST);
  assert.equal(seen.runs, 3);
});

test('now() runs whatever the rest, and stands for what was waiting', (t) => {
  const { work, seen, pass } = world(t);
  work.ask();
  work.ask();
  pass(REST / 2);
  work.now();
  assert.equal(seen.runs, 2);
  pass(REST / 2);
  assert.equal(seen.runs, 2, 'the run that waited is gone');
  work.ask();
  assert.equal(seen.runs, 2, 'the rest counts from now()');
});

test('cancel() drops what waits, and the next ask runs at once', (t) => {
  const { work, seen, pass } = world(t);
  work.cancel();
  work.ask();
  work.ask();
  work.cancel();
  pass(REST);
  assert.equal(seen.runs, 1);
  work.ask();
  assert.equal(seen.runs, 2);
});

test("a run that fails is the caller's when it asked, and goes to onError when the rest ended", (t) => {
  const { work, seen, pass } = world(t);
  seen.fails = true;
  assert.throws(() => work.ask(), /disk/);
  work.ask();
  assert.equal(seen.runs, 1, 'a failed run rests too');
  pass(REST);
  assert.deepEqual([seen.runs, seen.errors], [2, ['disk']]);
});
