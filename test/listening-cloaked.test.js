// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether Windows keeps a window on a desktop that is not on the screen.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { cloakReader } = require(srcPaths.file('src/main/listening/cloaked'));

const HANDLE = Buffer.from([0x34, 0x12, 0, 0, 0, 0, 0, 0]);

/** koffi, as far as this uses it: `answer` is what Windows writes, and `result` what it returns. */
function setUp({ answer = 0, result = 0, broken = false } = {}) {
  const asked = [];
  const logged = [];
  let loads = 0;
  const windows = { answer, result };
  const koffi = {
    out: (type) => type,
    pointer: (type) => type,
    load: (name) => {
      if (broken) throw new Error(`${name} is not there`);
      return {
        func:
          (...how) =>
          (window, what, cloaked, size) => {
            asked.push([how[1], window, what, size]);
            cloaked[0] = windows.answer;
            return windows.result;
          },
      };
    },
  };
  const isCloaked = cloakReader(
    () => {
      loads += 1;
      return koffi;
    },
    {
      error: (...args) => {
        logged.push(args);
      },
    },
  );
  return { isCloaked, windows, asked, logged, loads: () => loads };
}

test('a window on another desktop is cloaked, and one on this desktop is not', () => {
  const { isCloaked, windows, asked, loads } = setUp();
  assert.equal(loads(), 0, 'nothing is loaded before it is asked');
  assert.equal(isCloaked(HANDLE), false);
  windows.answer = 2;
  assert.equal(isCloaked(HANDLE), true);
  assert.deepEqual(asked[0], ['DwmGetWindowAttribute', 0x1234n, 14, 4]);
  assert.equal(loads(), 1);
});

test('a window Windows does not answer about counts as seen', () => {
  const { isCloaked } = setUp({ answer: 2, result: -1 });
  assert.equal(isCloaked(HANDLE), false);
});

test('without the library of the system it says so once, and asks no more', () => {
  const { isCloaked, logged, loads } = setUp({ broken: true });
  assert.deepEqual([isCloaked(HANDLE), isCloaked(HANDLE), loads(), logged.length], [false, false, 1, 1]);
});
