// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Hands that touch nothing, for the tests of src/main/hands: they write down
// what they were told to do, on a screen that says what the test wants. Time
// goes on only when somebody waits.

/** @typedef {import('../src/main/hands/native').NativeHands} NativeHands */
/** @typedef {import('../src/main/hands/native').Target} Target */

/** @type {Target} */
const NUMBERS = { id: '7', app: 'Numbers', title: 'Budget', pid: 40 };

/** @param {{ lettersAtOnce?: number }} [options] */
function fakeHands({ lettersAtOnce = 24 } = {}) {
  const world = {
    /** What was done, in order. @type {string[]} */
    log: [],
    now: 0,
    under: /** @type {Target | null} */ (NUMBERS),
    front: /** @type {Target | null} */ (NUMBERS),
    /** What somebody else did since it was last asked. */
    touches: 0,
    /** How many times more it says that something has not come through. */
    late: 0,
    held: /** @type {ReturnType<NativeHands['held']>} */ ('nothing'),
    /** Called at each wait, and after each thing that is done. */
    onPause: /** @type {(ms: number) => void} */ (() => {}),
    onDo: /** @type {(what: string) => void} */ (() => {}),
  };
  /** @param {string} what */
  const did = (what) => { world.log.push(what); world.onDo(what); };
  /** @type {Set<string>} */
  let letters = new Set();
  /** @type {NativeHands} */
  const native = {
    lends: [103, 104], lettersAtOnce, readyMs: 60,
    under: () => world.under,
    front: () => world.front,
    raise: (id) => { did(`raise ${id}`); },
    touches: () => { const { touches } = world; world.touches = 0; return touches; },
    isLate: () => { world.late -= 1; return world.late >= 0; },
    held: () => world.held,
    moveTo: ({ x, y }) => { did(`to ${Math.round(x)},${Math.round(y)}`); },
    press: (button, down) => { did(`${button} ${down ? 'down' : 'up'}`); },
    turn: (down) => { did(`wheel ${down ? 'down' : 'up'}`); },
    key: (name, down) => { did(`${name} ${down ? 'down' : 'up'}`); },
    ready: (wanted) => {
      const isNew = [...wanted].some(letter => !letters.has(letter));
      if (isNew) { letters = new Set(wanted); did(`ready ${[...wanted].join('')}`); }
      return isNew;
    },
    letter: (letter) => { did(`"${letter}"`); },
    letGoOfAll: () => { did('let go'); },
  };
  const pause = (/** @type {number} */ ms) => { world.now += ms; world.onPause(ms); return Promise.resolve(); };
  return { world, native, pause };
}

module.exports = { fakeHands, NUMBERS };
