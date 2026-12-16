// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A number in the lower part of an icon, as the sidebar's icons have it on the
// desktop and the tabs on the phone: how wide it is, and how much of the icon
// gives way to it. The number takes no room of its own, and always has the same
// size: a long one, such as the version, comes out of the icon at both sides.

import { formatPercent, memoryTotals } from './usage-chart';
import type { UsageData } from './usage-chart';

/** The icon's box and the number in it, in the units of a 24 × 24 viewBox. `top` is where the icon gives way to it. */
const FIGURE = { box: 24, fontSize: 10.5, baseline: 23.6, top: 15 } as const;

/** Between the digits and what is left of the icon beside them. */
const GAP = 1.2;

/** How wide a character of a bold interface font is, in ems: a digit, and what is not as wide. */
const DIGIT = 0.62;
const WIDTHS: Readonly<Record<string, number>> = { '.': 0.28, '/': 0.38, '-': 0.45, '%': 0.87 };

/**
 * The shape of `text`, in shares of the box: about how wide it is (over 1 when
 * it comes out of the icon), and `side`, what stays of the icon at each side of
 * it (0 when it takes the whole width).
 */
function figureShape(text: string): { width: number; side: number } {
  const width = Array.from(text).reduce((sum, char) => sum + (WIDTHS[char] ?? DIGIT), 0) * FIGURE.fontSize;
  return { width: width / FIGURE.box, side: Math.max(0, (FIGURE.box - width) / 2 - GAP) / FIGURE.box };
}

/** The Task Manager's number: what Axiboard and its sessions use of the memory installed ('19%'); empty before a measurement. */
function ramShare(data: UsageData | null | undefined): string {
  const { ours, installed } = memoryTotals(data);
  return formatPercent(ours, installed);
}

export { FIGURE, figureShape, ramShare };
