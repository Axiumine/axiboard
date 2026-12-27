// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A place of the window looks as it did, or all of the window where that place
// looks like any other; a cursor that blinks is waited for.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { pictureWith, windowOf } = require('../testing/screen-fakes');

const { placeAsShown } = require(srcPaths.file('src/main/screen-control/same-place'));

const PART = { x: 0, y: 0, width: 800, height: 600 };
const AT = { x: 500, y: 350 };

/** A window whose picture is what `shows` says of each part. */
const shotOf = (shows, window = windowOf()) => ({ window, place: window.area, part: PART, picture: pictureWith({ width: 800, height: 600 }, (part) => Buffer.from(shows(part))) });
const text = ({ x, y }) => `${x},${y}`;
const isAll = ({ width }) => width === PART.width;

/** Whether one comes that is as it was shown, and after how many looks. */
async function looksFor(shown, first, next = first) {
  let looks = 0;
  const taken = await placeAsShown(shown, AT, {
    first,
    again: async () => {
      looks += 1;
      return next;
    },
  });
  return [taken, looks];
}

test('a place is as it was shown, whatever changed in the rest of the window', async () => {
  const shown = shotOf(text);
  const elsewhere = shotOf((part) => (isAll(part) ? 'another' : text(part)));
  assert.deepEqual(await looksFor(shown, elsewhere), [elsewhere, 0]);
  const changed = shotOf((part) => `${text(part)}!`);
  assert.deepEqual(await looksFor(shown, changed), [null, 8]);
  assert.deepEqual(await looksFor(shown, changed, elsewhere), [elsewhere, 1], 'a cursor that blinks');
  assert.deepEqual(await looksFor(shown, shotOf(text, windowOf({ id: '8' }))), [null, 8], 'another window');
});

test('where a place looks like any other, all of the window has to be as it was', async () => {
  const blank = (all) => shotOf((part) => (isAll(part) ? all : 'white'));
  const same = blank('a list');
  assert.deepEqual(await looksFor(blank('a list'), same), [same, 0]);
  assert.deepEqual(await looksFor(blank('a list'), blank('a list that was scrolled')), [null, 8]);
});
