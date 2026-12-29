// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the cursor of a list is and what part of the list shows: the arithmetic of List and Table.

/** An index inside a list of `count`; 0 for an empty one. */
export const within = (index: number, count: number): number => Math.max(0, Math.min(index, count - 1));

/** The first row that shows, moved as little as needed for `index` to show in `height` rows. */
export function scrollTo(top: number, index: number, { height, count }: { height: number; count: number }): number {
  const rows = Math.max(1, height);
  const moved = Math.min(Math.max(top, index - rows + 1), index);
  return Math.max(0, Math.min(moved, count - rows));
}

/** The items whose text has every word of the query, in any case. */
export function filterItems<T>(items: readonly T[], query: string, textOf: (item: T) => string): readonly T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => {
    const text = textOf(item).toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
