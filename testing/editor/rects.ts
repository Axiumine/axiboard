// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// jsdom has no layout: a Range answers its client rectangles with an empty list the editor's measuring can read.

/** An empty DOMRectList (no box laid out). */
export function noRects(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => Array.from<DOMRect>({ length: 0 })[Symbol.iterator]() };
}
