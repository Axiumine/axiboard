// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';

import { pageFrom, rowsOf } from '../page';

// Hoisted above the imports by jest: the choices are read without the phone's files.
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: jest.fn() }));

test('the page opens on the RAM table, each table by itself, until told otherwise', () => {
  expect(pageFrom(undefined)).toEqual({ view: 'ram', merged: false });
  expect(pageFrom('disk')).toEqual({ view: 'ram', merged: false });
  expect(pageFrom({ view: 'cpu', merged: 'yes' })).toEqual({ view: 'ram', merged: false });
  expect(pageFrom({ view: 'disk', merged: true })).toEqual({ view: 'disk', merged: true });
});

const page = { view: 'ram' as const, merged: false, full: null };

test('both cards are always there, with the chosen table under them', () => {
  expect(rowsOf(page, false)).toEqual([['memory'], ['disk'], ['views'], ['ram']]);
  expect(rowsOf({ ...page, view: 'disk' }, false)).toEqual([['memory'], ['disk'], ['views'], ['graphs']]);
});

test('merged, each table is under its card', () => {
  expect(rowsOf({ ...page, merged: true }, false)).toEqual([['views'], ['memory'], ['ram'], ['disk'], ['graphs']]);
});

test('a wide window puts the cards side by side, and the merged tables too', () => {
  expect(rowsOf(page, true)).toEqual([['memory', 'disk'], ['views'], ['ram']]);
  expect(rowsOf({ ...page, merged: true }, true)).toEqual([['memory', 'disk'], ['views'], ['ram', 'graphs']]);
});

test('a card that fills the page is alone on it', () => {
  expect(rowsOf({ ...page, merged: true, full: 'memory' }, false)).toEqual([['memory']]);
  expect(rowsOf({ ...page, full: 'disk' }, true)).toEqual([['disk']]);
  expect(rowsOf({ ...page, full: 'graphs' }, false)).toEqual([['graphs']]);
});
