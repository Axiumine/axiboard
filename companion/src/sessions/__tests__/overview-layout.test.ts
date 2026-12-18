// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { attachedIds, cardFontSize, cardWidth, CARD_GAP, CARD_MIN_FONT, CARD_MIN_WIDTH, columnsFor, LIVE_LIMIT, rowsOf } from '../overview-layout';

describe('columnsFor', () => {
  it('holds one card in a narrow area, and never fewer', () => {
    expect(columnsFor(300)).toBe(1);
    expect(columnsFor(0)).toBe(1);
    expect(columnsFor(Number.NaN)).toBe(1);
  });

  it('counts the gaps between cards', () => {
    expect(columnsFor(CARD_MIN_WIDTH)).toBe(1);
    expect(columnsFor(2 * CARD_MIN_WIDTH + CARD_GAP)).toBe(2);
    expect(columnsFor(2 * CARD_MIN_WIDTH + CARD_GAP - 1)).toBe(1);
    expect(columnsFor(1200)).toBe(3);
  });
});

describe('cardWidth', () => {
  it('shares the row between the cards, the gaps out', () => {
    expect(cardWidth(1000, 1)).toBe(1000);
    expect(cardWidth(1000, 2)).toBe(494);
    expect(cardWidth(1000, 3, 10)).toBe(326);
  });

  it('is nothing without a width or a column', () => {
    expect(cardWidth(0, 2)).toBe(0);
    expect(cardWidth(500, 0)).toBe(0);
  });
});

describe('rowsOf', () => {
  it('cuts the cards into rows, the last one short', () => {
    expect(rowsOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(rowsOf([], 3)).toEqual([]);
  });

  it('takes a count below one as one', () => {
    expect(rowsOf([1, 2], 0)).toEqual([[1], [2]]);
    expect(rowsOf([1, 2, 3], 2.9)).toEqual([[1, 2], [3]]);
  });
});

describe('attachedIds', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  it('attaches the cards on screen, in page order', () => {
    expect([...attachedIds(order, new Set(['c', 'a']))]).toEqual(['a', 'c']);
  });

  it('stops at the limit', () => {
    expect(attachedIds(order, new Set(order)).size).toBe(LIVE_LIMIT);
    expect([...attachedIds(order, new Set(order), 2)]).toEqual(['a', 'b']);
  });

  it('attaches nothing that is not on screen', () => {
    expect(attachedIds(order, new Set()).size).toBe(0);
    expect(attachedIds(order, new Set(['z'])).size).toBe(0);
  });
});

describe('cardFontSize', () => {
  it('draws the largest text that holds the columns', () => {
    expect(cardFontSize(600, 100, 14)).toBe(10);
    expect(cardFontSize(1200, 100, 14)).toBe(14);
  });

  it('keeps to the smallest text', () => {
    expect(cardFontSize(100, 200, 14)).toBe(CARD_MIN_FONT);
    expect(cardFontSize(100, 200, 14, 8)).toBe(8);
  });

  it('is the largest text before the width or the columns are known', () => {
    expect(cardFontSize(0, 100, 14)).toBe(14);
    expect(cardFontSize(600, 0, 14)).toBe(14);
  });
});
