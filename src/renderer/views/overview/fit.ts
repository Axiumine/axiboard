// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a widget its card has room for (shared/src/overview/fit.ts), with the sizes of overview.css, in pixels.
import { CardFit } from '../../../../shared/src/overview/fit';

export const cardFit = new CardFit({
  pitch: 40,
  gap: 12,
  borders: 2,
  head: 40,
  foot: 10,
  lowHead: 30,
  lowFoot: 6,
  heights: { row: 28, tall: 48, under: 18, bar: 26, figures: 51, line: 24, more: 24, trouble: 24, why: 18, field: 36 },
  figuresGap: 8,
  columnGap: 12,
  wideFigure: 84,
  narrowFigure: 76,
  inlineFigure: 104,
  // The content of a card 460 px wide, where overview.css makes the figures smaller.
  narrow: 430,
});
