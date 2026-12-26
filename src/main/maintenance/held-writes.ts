// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The writes that wait for a compaction of the database (service.ts). It locks the whole file, for minutes when it is large,
// and a write of the main process would stop the app until its end. What the app writes by itself, with nobody waiting for
// it, is held here meanwhile, and done after, in its order.

let held: (() => void)[] | null = null;

export function startHolding(): void {
  held ??= [];
}

/** Keeps the write for later while the database is compacted; false when it is not: then the write can be done now. */
export function holdWrite(write: () => void): boolean {
  held?.push(write);
  return held !== null;
}

/** Holds no more, and gives what was held. */
export function takeHeld(): (() => void)[] {
  const writes = held ?? [];
  held = null;
  return writes;
}
