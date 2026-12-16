// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** The item of a list (an array, a NodeList) at `index`, counted from the end when negative; a test fails where there is none. */
export function nth<T>(list: ArrayLike<T>, index: number): T {
  const item = Array.from(list).at(index);
  if (item === undefined) throw new Error(`no item at ${index} of ${list.length}`);
  return item;
}
