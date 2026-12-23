// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { CardFit } from '@axiboard/shared/overview/fit';

// How much of a widget its card has room for (shared/src/overview/fit.ts), with the sizes of this app's cards, in dp. What
// can be pressed is 48 high at least, so a row of the grid is higher than on the desktop. The styles of components/overview
// take their heights from here.

/** Under the content of a card, and of one of two rows. */
export const FOOT = 6;
export const LOW_FOOT = 2;

export const cardFit = new CardFit({
  pitch: 56,
  gap: 12,
  borders: 2,
  head: 48,
  foot: FOOT,
  lowHead: 48,
  lowFoot: LOW_FOOT,
  heights: { row: 48, tall: 56, bar: 48, figures: 56, line: 28, more: 48, trouble: 48, why: 18, field: 56 },
  figuresGap: 8,
  columnGap: 12,
  wideFigure: 96,
  narrowFigure: 84,
  inlineFigure: 116,
  narrow: 430,
});

/** How much bigger the text of a card can be in the heights above. A phone can ask for twice as big. */
export const MOST_TEXT_SCALE = 1.3;

/** The space between two cards, and around them. */
export const GAP = 12;
/** What a card has on each side of its content. */
export const CARD_PADDING = 12;
/** From this width of its content on, that of a card of 560 as on the desktop, a row has room for its detail beside its text and its state. */
export const DETAIL_FROM = 534;
/** A tall row of a narrow card with two buttons, which go under its text. */
export const STACKED = 96;
/** A bar that is only read. */
export const QUIET_BAR = 32;
