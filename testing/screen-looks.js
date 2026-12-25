// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A session that looks at a screen that is made up, and draws on it, for the
// tests of src/main/screen/looks.ts; its user says yes until they are told not to.
const assert = require('node:assert/strict');
const srcPaths = require('./paths');
const { askedOf, fakeEyes } = require('./screen-fakes');

/** @type {typeof import('../src/main/screen/looks')} */
const { Looks } = require(srcPaths.file('src/main/screen/looks'));
/** @type {typeof import('../src/main/session-control-messages')} */
const { Refusal } = require(srcPaths.file('session-control-messages'));
/** @type {typeof import('../src/main/tool-image')} */
const { ImageAnswer } = require(srcPaths.file('tool-image'));

/** @typedef {import('../src/main/screen/gate').Looker} Looker */
/** @typedef {import('../src/main/screen/coordinates').Area} Area */
/** @typedef {import('../src/common/screen-drawing').ShownDrawing['marks'][number]} Mark */

/** @param {Mark} mark @returns {Area} */
const placeOf = mark => ('area' in mark ? mark.area : { ...('at' in mark ? mark.at : mark.from), width: 10, height: 10 });

/** @param {{ on?: boolean, locked?: boolean } & NonNullable<Parameters<typeof fakeEyes>[0]>} [options] */
function lookingWorld({ on = true, locked = false, ...screen } = {}) {
  const state = {
    on, locked, isAsking: false, isActing: false, hasEnded: false,
    asked: /** @type {import('../src/main/screen/eyes').Wanted[]} */ ([]),
    taken: /** @type {import('../src/main/screen/eyes').Wanted[]} */ ([]),
    drawn: /** @type {unknown[]} */ ([]),
    front: /** @type {Area | null} */ (null),
    /** What a drawing would cover; null for the place of each mark. */
    covers: /** @type {Area[] | null} */ (null),
    yes: /** @type {Looker['allow']} */ (() => Promise.resolve()),
    /** Ends once what is drawn can be seen. */
    showing: /** @type {() => Promise<void>} */ (() => Promise.resolve()),
  };
  const fake = fakeEyes(screen);
  const looks = new Looks({
    eyes: fake.eyes, isOn: () => state.on, isLocked: () => Promise.resolve(state.locked), isAsking: () => state.isAsking, isActing: () => state.isActing, inFront: () => state.front,
    drawings: { show: (drawing) => { state.drawn.push(drawing); return state.showing(); }, clear: () => { state.drawn.push('cleared'); }, extentsOf: ({ marks }) => state.covers ?? marks.map(placeOf), owns: id => id === 'drawn' },
  });
  /** @type {Looker} */
  const looker = {
    id: 's1', name: 'Fix the parser', allow: (what, asked) => { state.asked.push(what); return state.yes(what, asked); }, mayStill: () => !state.hasEnded,
    takeBack: (what) => { state.taken.push(what); },
  };
  const look = async (/** @type {Parameters<typeof looks.look>[1]} */ args = {}, who = looker) => {
    const answer = await looks.look(who, args);
    assert.ok(answer instanceof ImageAnswer);
    return { .../** @type {Record<string, unknown>} */ (JSON.parse(answer.text)), bytes: askedOf(answer.bytes) };
  };
  /** What was drawn last. */
  const lastDrawn = () => /** @type {import('../src/main/screen/marking').Drawing} */ (state.drawn.at(-1));
  return { ...fake, state, looks, looker, look, lastDrawn };
}

/** For assert.rejects: a refusal with these words. @param {RegExp} reason */
const saying = reason => (/** @type {unknown} */ err) => err instanceof Refusal && reason.test(err.message);

module.exports = { lookingWorld, saying };
