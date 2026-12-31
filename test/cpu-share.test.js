// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How busy the processors are, between two readings of os.cpus() (src/main/cpu-share.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createCpuShare } = require(srcPaths.file('src/main/cpu-share.ts'));

/** A computer of two cores that a test makes busy. */
function computer() {
  const cores = [0, 1].map(() => ({ times: { user: 1000, nice: 0, sys: 1000, idle: 8000, irq: 0 } }));
  const state = { at: 0 };
  const work = (busy, idle) => {
    for (const { times } of cores) {
      times.user += busy;
      times.idle += idle;
    }
  };
  const share = createCpuShare(
    () => cores.map(({ times }) => ({ times: { ...times } })),
    () => state.at,
  );
  return { share, work, state };
}

test('the first measurement is between its own start and end', () => {
  const { share, work } = computer();
  const end = share.begin();
  work(30, 70);
  assert.equal(end(), 30);
});

test('the next ones are since the one before, not since the computer started', () => {
  const { share, work, state } = computer();
  share.begin()();
  work(500, 500);
  state.at = 10_000;
  const end = share.begin();
  work(250, 750);
  assert.equal(end(), 38, '750 of 2000 milliseconds');
});

test('an old reading is left: it says how busy the computer was', () => {
  const { share, work, state } = computer();
  share.begin()();
  work(100_000, 0);
  state.at = 60_001;
  const end = share.begin();
  work(10, 90);
  assert.equal(end(), 10);
});

test('with no time between the two there is no share', () => {
  assert.equal(computer().share.begin()(), null);
});
