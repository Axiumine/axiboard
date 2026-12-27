// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Work done a few at a time: what comes while all the places are taken waits, and goes in its order.

export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

/** `places` works at a time. One that fails gives its place to the next as one that ends well does. */
export function createTurns(places: number): InTurn {
  const waiting: (() => void)[] = [];
  let free = places;

  return async (work) => {
    if (free > 0) free -= 1;
    else
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}
