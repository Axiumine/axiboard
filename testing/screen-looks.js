// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A session that looks at a screen that is made up, and draws on it, for the
// tests of src/main/screen/looks.ts; its user says yes until they are told not to.
const assert = require('node:assert/strict');
const srcPaths = require('./paths');
const { askedOf, fakeEyes } = require('./screen-fakes');

const { Looks } = require(srcPaths.file('src/main/screen/looks'));
const { Refusal } = require(srcPaths.file('session-control-messages'));
const { ImageAnswer } = require(srcPaths.file('tool-image'));

function lookingWorld({ on = true, locked = false, ...screen } = {}) {
  const state = { on, locked, asked: [], taken: [], drawn: [], isAsking: false, front: null, hasEnded: false, yes: () => Promise.resolve() };
  const fake = fakeEyes(screen);
  const looks = new Looks({
    eyes: fake.eyes, isOn: () => state.on, isLocked: () => Promise.resolve(state.locked), isAsking: () => state.isAsking, inFront: () => state.front,
    drawings: { show: (drawing) => { state.drawn.push(drawing); }, clear: () => { state.drawn.push('cleared'); }, extentsOf: ({ marks }) => marks.map(({ area, at }) => area ?? { ...at, width: 10, height: 10 }), owns: id => id === 'drawn' },
  });
  const looker = {
    id: 's1', name: 'Fix the parser', allow: (what, asked) => { state.asked.push(what); return state.yes(what, asked); }, mayStill: () => !state.hasEnded,
    takeBack: (what) => { state.taken.push(what); },
  };
  const look = async (args = {}, who = looker) => {
    const answer = await looks.look(who, args);
    assert.ok(answer instanceof ImageAnswer);
    return { ...JSON.parse(answer.text), bytes: askedOf(answer.bytes) };
  };
  return { ...fake, state, looks, looker, look };
}

/** For assert.rejects: a refusal with these words. */
const saying = reason => err => err instanceof Refusal && reason.test(err.message);

module.exports = { lookingWorld, saying };
