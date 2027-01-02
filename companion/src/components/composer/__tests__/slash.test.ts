// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import { putAtSlash, slashTyped, withoutSlash } from '../slash';

// The "/" of the keyboard: where it opens the commands, and what a pick does to the text around it.

it.each([
  ['', '/', 0],
  ['fix it ', 'fix it /', 7],
  ['fix it now', 'fix it /now', 7],
  ['line\n', 'line\n/', 5],
])('opens the commands at the start of a word: %j, then %j', (before, after, at) => expect(slashTyped(before, after)).toBe(at));

it.each([
  ['src', 'src/'],
  ['http:/', 'http://'],
  ['on 2', 'on 2/'],
  ['fix', 'fix '],
  ['', '/compact'],
  ['a /b', 'a b'],
  ['a b', 'x /b'],
])('does not inside a word, nor for a text that came otherwise: %j, then %j', (before, after) => expect(slashTyped(before, after)).toBeNull());

it('puts the pick in place of the slash, and the cursor after it', () => {
  expect(putAtSlash('/', 0, '/compact ')).toEqual({ text: '/compact ', cursor: 9 });
  expect(putAtSlash('fix it / now', 7, '/review')).toEqual({ text: 'fix it /review now', cursor: 15 });
  expect(putAtSlash('fix it /now', 7, '/review')).toEqual({ text: 'fix it /review now', cursor: 15 });
});

it('takes the slash away once a command was run, and nothing else', () => {
  expect(withoutSlash('fix it / now', 7)).toBe('fix it  now');
  expect(withoutSlash('fix it', 2)).toBe('fix it');
});
