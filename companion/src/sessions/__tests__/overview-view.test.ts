// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it, jest } from '@jest/globals';

import { CARD_HEIGHT } from '../overview-layout';
import { NO_CHOICE, overviewShape, parseOverviewView, sharedLength, steppedSize } from '../overview-view';

jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));

const view = (over: object) => parseOverviewView(over);

it('reads only choices it offers', () => {
  const chosen = { columns: 3, rows: 2, cardWidth: 560, cardHeight: 440, carousels: true, axis: 'down', fit: true };
  expect(view(chosen)).toEqual(chosen);
  expect(view({ columns: 9, rows: -1, cardWidth: 100, cardHeight: 5000, axis: 'up', fit: 1 })).toEqual(NO_CHOICE);
  // As an app from before the sizes kept it.
  expect(view({ columns: 2, rows: 0, carousels: true })).toEqual({ ...NO_CHOICE, columns: 2, carousels: true });
  expect(view(null as unknown as object)).toEqual(NO_CHOICE);
});

it('takes the columns chosen, and makes the chosen rows fill the page', () => {
  expect(overviewShape(view({}), 1200, 900)).toEqual({ columns: 3, width: 392, cardHeight: CARD_HEIGHT });
  expect(overviewShape(view({ columns: 2, rows: 2 }), 1200, 900)).toEqual({ columns: 2, width: 594, cardHeight: 438 });
  expect(overviewShape(view({ rows: 3 }), 1200, 300).cardHeight).toBe(200);
});

it('draws cards of the size chosen, as many in a row as fit, never wider than the page', () => {
  expect(overviewShape(view({ cardWidth: 560, cardHeight: 480 }), 1200, 900)).toEqual({ columns: 2, width: 560, cardHeight: 480 });
  expect(overviewShape(view({ cardWidth: 1600 }), 900, 900)).toMatchObject({ columns: 1, width: 900 });
  expect(overviewShape(view({ cardWidth: 560 }), -32, 0)).toMatchObject({ columns: 1, width: 0 });
});

it('changes a size a step at a time from the one in use, within what the desktop allows', () => {
  expect([steppedSize('cardWidth', 0, 1), steppedSize('cardWidth', 560, -1), steppedSize('cardWidth', 320, -1), steppedSize('cardWidth', 1600, 1)]).toEqual([420, 520, 320, 1600]);
  expect([steppedSize('cardHeight', 0, -1), steppedSize('cardHeight', 200, -1), steppedSize('cardHeight', 1180, 1)]).toEqual([280, 200, 1200]);
});

it('shares the room of a carousel among its cards, down to the least that shows something', () => {
  expect([sharedLength(1200, 2, 'across'), sharedLength(1200, 20, 'across'), sharedLength(1200, 0, 'across')]).toEqual([594, 160, 1200]);
  expect([sharedLength(812, 2, 'down'), sharedLength(812, 9, 'down')]).toEqual([400, 200]);
});
