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
    /** In thousandths of a second; the computer started this long ago. */
    now: 0,
    /** Where the mouse is, and how far it may go. */
    pointer: { x: 0, y: 0 },
    edge: 2000,
    under: /** @type {Target | null} */ (NUMBERS),
    front: /** @type {Target | null} */ (NUMBERS),
    /** The window at a point, for a test where they are not all the same. @type {(at: { x: number, y: number }) => Target | null} */
    at: () => world.under,
    copies: /** @type {number | null} */ (5),
    /** What somebody else did since it was last asked. */
    touches: 0,
    /** How many times more it says that something has not come through. */
    late: 0,
    /** How many times the system does not let all go up. */
    stuck: 0,
    /** Whether something it pressed is down yet. */
    isHolding: false,
    held: /** @type {ReturnType<NativeHands['held']>} */ ('nothing'),
    /** Called at each wait, and after each thing that is done. */
    onPause: /** @type {(ms: number) => void} */ (() => {}),
    onDo: /** @type {(what: string) => void} */ (() => {}),
  };
  /** @param {string} what */
  const did = (what) => {
    world.log.push(what);
    world.onDo(what);
  };
  /** @type {Set<string>} */
  let letters = new Set();
  /** A button and the wheel take the mouse with them, when it is not there. @param {{ x: number, y: number } | undefined} at */
  const goes = (at) => {
    if (!at || (Math.round(at.x) === world.pointer.x && Math.round(at.y) === world.pointer.y)) return;
    native.moveTo(at);
  };
  /** @type {NativeHands} */
  const native = {
    lettersAtOnce,
    readyMs: 60,
    under: (at) => world.at(at),
    front: () => world.front,
    pointer: () => world.pointer,
    raise: (id) => {
      did(`raise ${id}`);
    },
    touches: () => {
      const { touches } = world;
      world.touches = 0;
      return touches;
    },
    copies: () => world.copies,
    isLate: () => {
      world.late -= 1;
      return world.late >= 0;
    },
    isHolding: () => world.isHolding,
    held: () => world.held,
    moveTo: ({ x, y }) => {
      world.pointer = { x: Math.min(Math.round(x), world.edge), y: Math.min(Math.round(y), world.edge) };
      did(`to ${Math.round(x)},${Math.round(y)}`);
    },
    press: (button, down, at) => {
      goes(at);
      did(`${button} ${down ? 'down' : 'up'}`);
    },
    turn: (down, at) => {
      goes(at);
      did(`wheel ${down ? 'down' : 'up'}`);
    },
    key: (name, down) => {
      did(`${name} ${down ? 'down' : 'up'}`);
    },
    ready: (wanted) => {
      const isNew = [...wanted].some((letter) => !letters.has(letter));
      if (isNew) {
        letters = new Set(wanted);
        did(`ready ${[...wanted].join('')}`);
      }
      return isNew;
    },
    letter: (letter) => {
      did(`"${letter}"`);
    },
    letGoOfAll: (lent = []) => {
      did(['let go', ...lent.map(({ code, letter }) => `${code} ${letter}`)].join(' '));
      world.stuck -= 1;
      return world.stuck < 0;
    },
  };
  const pause = (/** @type {number} */ ms) => {
    world.now += ms;
    world.onPause(ms);
    return Promise.resolve();
  };
  return { world, native, pause };
}

module.exports = { fakeHands, NUMBERS };
