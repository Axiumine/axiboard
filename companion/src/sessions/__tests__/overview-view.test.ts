// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it, jest } from '@jest/globals';

import { CARD_HEIGHT } from '../overview-layout';
import { overviewShape, parseOverviewView } from '../overview-view';

jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));

it('reads only choices it offers', () => {
  expect(parseOverviewView({ columns: 3, rows: 2, carousels: true })).toEqual({ columns: 3, rows: 2, carousels: true });
  expect(parseOverviewView({ columns: 9, rows: -1 })).toEqual({ columns: 0, rows: 0, carousels: false });
});

it('takes the columns chosen, and makes the chosen rows fill the page', () => {
  expect(overviewShape(parseOverviewView({}), 1200, 900)).toEqual({ columns: 3, cardHeight: CARD_HEIGHT });
  expect(overviewShape(parseOverviewView({ columns: 2, rows: 2 }), 1200, 900)).toEqual({ columns: 2, cardHeight: 438 });
  expect(overviewShape(parseOverviewView({ rows: 3 }), 1200, 300).cardHeight).toBe(200);
});
