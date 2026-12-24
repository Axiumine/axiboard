// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext } from 'react';

import type { FigureLook } from '@axiboard/shared/overview/figures';
import { CardFit, type PartHeights } from '@axiboard/shared/overview/fit';

// How much of a widget its card has room for (shared/src/overview/fit.ts), with the sizes of this app's cards, in dp. What
// can be pressed is 48 high at least, so a row of the grid is higher than on the desktop.
//
// The text of a card is as big as the phone asks for, up to twice, and its heights grow with it. A row of the grid does
// too, so a card has room for about as many lines as with the usual text, and the Overview gets longer; what has no room any
// more is counted in “+N more”, as ever.

/** The space between two cards, and around them. */
export const GAP = 12;
/** What a card has on each side of its content. */
export const CARD_PADDING = 12;
/** Under the content of a card, and of one of two rows. */
export const FOOT = 6;
export const LOW_FOOT = 2;

/** The heights of a card's parts with a text of the usual size. The ones of 48 have room for one line twice as big. */
export const HEIGHTS: PartHeights = { row: 48, tall: 56, under: 18, bar: 48, figures: 56, line: 28, more: 48, trouble: 48, why: 18, field: 56 };

const MOST_TEXT_SCALE = 2;
/**
 * What a text of any size gains when it is twice as big, and what its line does. A large text gains as much as a small one,
 * as the system does with its own: a figure twice as big would leave no room for its word.
 */
const FONT_GAIN = 12;
const LINE_GAIN = 16;

/** How wide a letter is, as a part of the size of its text: a little more than most. */
const LETTER = 0.52;
/** Chinese, Japanese and Korean letters, and the full-width forms: each is as wide as two. The rarer ones and the emojis are two units long already. */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/g;

const lettersIn = (text: string): number => text.length + (text.match(WIDE)?.length ?? 0);

/** The sizes of the cards for how big the text is. */
export type CardScale = {
  fit: CardFit;
  /** How big a text is that has this size as a rule, and how high its line. */
  font: (size: number) => number;
  line: (height: number) => number;
  /** About how wide a text comes out, of the size given for the usual one. */
  widthOf: (text: string, size: number) => number;
  /** A tall row of a narrow card with two buttons, which go under its text; and that text. */
  stacked: number;
  stackedText: number;
  /** A bar that is only read. */
  quietBar: number;
  /** What is seen of a button, in an area as high as a finger needs. */
  button: number;
  /** From this width of its content on, that of a card of 560 as on the desktop, a row has room for its detail beside its text and its state. */
  detailFrom: number;
  /** Up to this width, that of a card of a quarter of a small screen, the name of a row with two buttons comes before its state, and the text of a bar before the bar. */
  tightTo: number;
};

/** `textScale` is what the phone asks for: 1 for a text of the usual size. */
export function cardScaleFor(textScale: number): CardScale {
  const gain = Math.min(textScale, MOST_TEXT_SCALE) - 1;
  const font = (size: number) => size + FONT_GAIN * gain;
  // A smaller text keeps the height of its line.
  const more = Math.round(LINE_GAIN * Math.max(0, gain));
  /** A width that is right for so many letters. */
  const wide = (width: number) => Math.round((width * font(14)) / 14);
  const fit = new CardFit({
    // Half of the two lines that the lowest card, of two rows, has room for.
    pitch: 56 + more,
    gap: GAP,
    borders: 2,
    head: 48,
    foot: FOOT,
    lowHead: 48,
    lowFoot: LOW_FOOT,
    heights: { ...HEIGHTS, tall: HEIGHTS.tall + 2 * more, figures: HEIGHTS.figures + 2 * more, line: HEIGHTS.line + more, why: HEIGHTS.why + more, under: HEIGHTS.under + more },
    figuresGap: 8,
    narrow: wide(430),
  });
  return {
    fit,
    font,
    line: (height) => height + more,
    widthOf: (text, size) => lettersIn(text) * font(size) * LETTER,
    stacked: 96 + 2 * more,
    stackedText: 48 + 2 * more,
    quietBar: 32 + more,
    button: Math.min(46, 34 + more),
    detailFrom: wide(534),
    tightTo: wide(240),
  };
}

/** The space between two columns of figures. */
export const FIGURES_GAP = 12;

/** The size of the word of a figure. */
const WORD = 12;
/** The value of a figure is bold: its digits and signs are wider than most letters, and its points and strokes narrower. */
const BOLD = 0.67;
const BOLD_NARROW = 0.4;
const NARROW = /[.,:/()| ]/;

const boldLetters = (text: string): number => Array.from(text).reduce((sum, letter) => sum + (NARROW.test(letter) ? BOLD_NARROW : BOLD), 0);

/** How the figures are written: over their words, or beside them in a card of one line. */
export const figureLookFor = ({ font, widthOf }: CardScale, isInline: boolean): FigureLook => ({
  fonts: { value: { short: isInline ? 19 : 23, long: 16, longest: 14 }, word: WORD },
  widthOf: (text, size) => (size === WORD ? widthOf(text, size) : boldLetters(text) * font(size)),
  beside: isInline ? 6 : null,
});

/** The sizes the cards of an Overview are drawn with: the Overview gives them, from the size of the text in the phone's settings. */
export const CardScaleContext = createContext(cardScaleFor(1));

export const useCardScale = (): CardScale => useContext(CardScaleContext);
