// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comparison every format's check shares (losses.ts): named parts with a fingerprint, before and after.

/** Whether the user's changes explain that the part `name` went, or is not what it was. */
export type Explained = (name: string, now: 'changed' | 'removed') => boolean;

/** The names of the parts that went or changed with nothing to explain it. A new part loses nothing. */
export function lostParts(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>, explained: Explained): string[] {
  const lost: string[] = [];
  for (const [name, fingerprint] of before) {
    const now = after.get(name);
    if (now === fingerprint) continue;
    if (!explained(name, now === undefined ? 'removed' : 'changed')) lost.push(name);
  }
  return lost;
}
