// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import { putAtSlash, slashBefore } from '../slash';

// A command typed in the chat's field of a phone: where it is, and what a pick does to the text around it.

it.each([
  ['/', 1, { at: 0, typed: '/' }],
  ['/comp', 5, { at: 0, typed: '/comp' }],
  ['fix it /', 8, { at: 7, typed: '/' }],
  ['fix it /re now', 10, { at: 7, typed: '/re' }],
  ['line\n/re', 8, { at: 5, typed: '/re' }],
  // The cursor says what was typed: here the "/" was put before a word that was there.
  ['fix it /now', 8, { at: 7, typed: '/' }],
])('finds the one that ends at the cursor: %j at %d', (text, cursor, found) => expect(slashBefore(text, cursor)).toEqual(found));

it.each([
  ['', 0],
  ['fix it', 6],
  ['src/', 4],
  ['on 2/3', 6],
  ['/comp now', 9],
  ['/comp ', 6],
  ['/comp', 0],
])('finds none inside a word, nor once the cursor left it: %j at %d', (text, cursor) => expect(slashBefore(text, cursor)).toBeNull());

it('puts the pick in place of what was typed of it, and the cursor after it', () => {
  expect(putAtSlash('/comp', { at: 0, typed: '/comp' }, '/compact ')).toEqual({ text: '/compact ', cursor: 9 });
  expect(putAtSlash('fix it /re now', { at: 7, typed: '/re' }, '/review ')).toEqual({ text: 'fix it /review now', cursor: 15 });
  expect(putAtSlash('fix it /now', { at: 7, typed: '/' }, '/review ')).toEqual({ text: 'fix it /review now', cursor: 15 });
});
