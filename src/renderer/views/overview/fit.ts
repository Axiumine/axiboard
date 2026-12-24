// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a widget its card has room for (shared/src/overview/fit.ts), with the sizes of overview.css, in pixels.
import type { FigureLook } from '../../../../shared/src/overview/figures';
import { CardFit } from '../../../../shared/src/overview/fit';

export const cardFit = new CardFit({
  pitch: 40,
  gap: 12,
  borders: 2,
  head: 40,
  foot: 10,
  lowHead: 30,
  lowFoot: 6,
  heights: { row: 28, tall: 48, under: 18, bar: 24, figures: 51, line: 24, more: 24, trouble: 24, why: 18, field: 36 },
  figuresGap: 8,
  // The content of a card 460 px wide, where overview.css makes the figures smaller.
  narrow: 430,
});

/** The space between two columns of figures. */
export const FIGURES_GAP = 10;

const NARROW = "fijlt.,:;·'|()/ ";

/** How wide a letter is, as a part of the size of its text: about, in the fonts of the app. */
function letterWidth(letter: string): number {
  if (NARROW.includes(letter)) return 0.34;
  return /[\d$]/.test(letter) ? 0.62 : 0.56;
}

/** How the figures are written, by the width of what is in the card: over their words, or beside them in a card of one line. */
export function figureLookFor(width: number, isInline: boolean): FigureLook {
  const value = cardFit.isNarrow(width) ? { short: 20, long: 15, longest: 13 } : { short: 24, long: 18, longest: 15 };
  return {
    fonts: { value: isInline ? { short: 18, long: 15, longest: 13 } : value, word: 12 },
    widthOf: (text, size) => Array.from(text).reduce((sum, letter) => sum + letterWidth(letter) * size, 0),
    beside: isInline ? 6 : null,
  };
}
