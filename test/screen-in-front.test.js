// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// When the window of an app is as the user works in it (src/main/screen/front.ts,
// looks.ts): only then is it looked at for them, so that what is found there can
// be marked, and two pictures of it are of a window that is in front.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookingWorld, saying } = require('../testing/screen-looks');
const { windowOf } = require('../testing/screen-fakes');
const { FIREFOX: ON_SCREEN, screenApp } = require('../testing/screen-app');

/** @typedef {import('../src/main/screen/eyes').SeenWindow} SeenWindow */

const FIREFOX = windowOf();
const MAIL = windowOf({ id: '8', app: 'Mail', title: 'Inbox' });
const OURS = windowOf({ id: '9', app: 'Axiboard', title: 'Axiboard', isOurs: true });
/** On the other side of the screen. */
const ASIDE = { ...OURS, area: { x: 1000, y: 0, width: 300, height: 300 } };

/** Why Firefox is not looked at yet. @param {SeenWindow[]} windows @param {Partial<ReturnType<typeof lookingWorld>['state']>} [more] */
async function why(windows, more = {}) {
  const { looks, looker, state } = lookingWorld({ windows });
  Object.assign(state, more);
  const found = await looks.findInFront(looker, 'Firefox');
  assert.equal(found.window, found.why ? null : windows.find(({ title }) => title === 'News'));
  return found.why;
}

test('the first window with a title is the one in front, where nobody says which one the user works in', async () => {
  assert.equal(await why([FIREFOX, MAIL, OURS]), null);
  assert.equal(await why([windowOf({ id: '1', app: 'Dock', title: '' }), FIREFOX]), null, 'the bars of a desktop have none');
  assert.equal(await why([MAIL, FIREFOX]), 'behind');
  assert.equal(await why([OURS, FIREFOX]), 'behind');
  assert.equal(await why([MAIL]), 'behind', 'it may be opened now');
  assert.equal(await why([]), 'behind');
});

test('where it is said, what is kept over all the others is not in the way, and a window that only lies in front is not enough', async () => {
  assert.equal(await why([MAIL, { ...FIREFOX, isActive: true }]), null);
  assert.equal(await why([FIREFOX, { ...MAIL, isActive: true }]), 'behind');
  assert.equal(await why([FIREFOX, { ...windowOf({ id: '1', app: 'explorer', title: '' }), isActive: true }]), 'behind');
});

test("its whole name counts, and one without a name is nobody's", async () => {
  assert.equal(await why([windowOf({ app: 'Firefox Helper' })]), 'behind');
  assert.equal(await why([windowOf({ app: '', title: 'Firefox' })]), 'behind');
  assert.equal(await why([windowOf({ app: 'Navigator', program: 'org.mozilla.Firefox' })]), null);
});

test('while Axiboard has the keyboard, or one of its windows is over it, it is not looked at', async () => {
  assert.equal(await why([FIREFOX], { front: { x: 0, y: 0, width: 1, height: 1 } }), 'behind');
  assert.equal(await why([OURS, { ...FIREFOX, isActive: true }]), 'covered');
  assert.equal(await why([ASIDE, { ...FIREFOX, isActive: true }]), null);
  assert.equal(await why([{ ...FIREFOX, isActive: true }, OURS]), null);
});

test("a window of Axiboard that never takes the keyboard, as the sign of the microphone, is in nobody's way", async () => {
  assert.equal(await why([OURS, FIREFOX], { signs: ['9'] }), null);
  assert.equal(await why([OURS, { ...FIREFOX, isActive: true }], { signs: ['9'] }), null);
});

test('it holds to the limits of a look', async () => {
  await assert.rejects(why([FIREFOX], { on: false }), saying(/turned off/));
  await assert.rejects(why([FIREFOX], { locked: true }), saying(/locked/));
  await assert.rejects(why([FIREFOX, windowOf({ id: '3', app: '1Password' })]), saying(/password manager/));
  const { looks, looker } = lookingWorld();
  const ending = new AbortController();
  ending.abort();
  await assert.rejects(looks.findInFront(looker, 'Firefox', ending.signal), saying(/cancelled/));
});

test('what sees is unlocked before the app has to be in front, once, and only where the system asks', async () => {
  const { looks, looker, state, screen, codes } = lookingWorld();
  await looks.unlock(looker, 'Firefox');
  assert.deepEqual([state.asked, codes], [[], []]);
  screen.code = '417';
  await looks.unlock(looker, 'Firefox');
  assert.deepEqual([state.asked, codes], [[{ kind: 'app', app: 'Firefox' }], ['417']]);
  state.on = false;
  await assert.rejects(looks.unlock(looker, 'Firefox'), saying(/turned off/));
});

test('of some places the first where the window is seen is told, and none that is under another or off the screen', async () => {
  const { looks, screen, state } = lookingWorld({ windows: [windowOf({ id: '8', app: 'Mail', area: { x: 100, y: 50, width: 100, height: 100 } }), FIREFOX] });
  const [under, outside, seen] = [
    { x: 150, y: 100 },
    { x: 5, y: 5 },
    { x: 400, y: 300 },
  ];
  assert.equal(await looks.firstBare(FIREFOX, [[seen, under], [outside], [seen]]), 2);
  assert.equal(await looks.firstBare(FIREFOX, [[under]]), -1);
  state.offScreen = ({ x }) => x > 300;
  assert.equal(await looks.firstBare(FIREFOX, [[seen]]), -1);
  state.offScreen = () => false;
  state.owned = ['8'];
  assert.equal(await looks.firstBare(FIREFOX, [[under]]), 0, 'a drawing of Axiboard is in no way of another');
  screen.windows = [FIREFOX, windowOf({ id: '3', app: '1Password' })];
  await assert.rejects(looks.firstBare(FIREFOX, [[seen]]), saying(/password manager/));
});

test('nothing is drawn for a place that is off the screen, and whoever drew is told when it goes', async () => {
  const { looks, looker, state, lastDrawn } = lookingWorld();
  const shot = await looks.shoot(looker, 'Firefox');
  const at = { x: 400, y: 300 };
  let gone = 0;
  const toDraw = {
    shot,
    marks: [{ kind: /** @type {'pointer'} */ ('pointer'), at, text: null }],
    bare: [at],
    gone: () => {
      gone += 1;
    },
  };
  await looks.drawOn(looker, toDraw);
  assert.deepEqual([lastDrawn().by, gone], ['Fix the parser', 0]);
  looks.clearMarks();
  assert.equal(gone, 1);
  looks.stop();
  assert.equal(gone, 1);
  state.offScreen = () => true;
  await assert.rejects(looks.drawOn(looker, toDraw), saying(/Too little of it is on the screen/));
});

test('in the app, a window of its own that takes no keyboard is known by its number', async (t) => {
  // The process that reads the windows is let go a while after the last question.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { state, screen } = screenApp();
  const { looker } = lookingWorld();
  state.onScreen = [{ ...ON_SCREEN, id: '5', app: 'Axiboard', title: 'Axiboard is listening' }, ON_SCREEN];
  const own = (/** @type {boolean} */ isFocusable) => [{ isFocusable: () => isFocusable, getMediaSourceId: () => 'window:5:0' }];
  state.own = own(true);
  assert.equal((await screen.looks.findInFront(looker, 'Firefox')).why, 'behind');
  state.own = own(false);
  assert.equal((await screen.looks.findInFront(looker, 'Firefox')).why, null);
});
