// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was asked of the computer and is not over, and what is open in the lists.

export interface Marks {
  /** Owners being stopped. */
  readonly stopping: ReadonlySet<string>;
  /** Owners asked to stop: while they are still listed, the next step is Force kill. */
  readonly stopAsked: ReadonlySet<string>;
  /** Processes asked to end (killKey). */
  readonly killAsked: ReadonlySet<string>;
  /** Code graphs being deleted, and indexed again, by name. */
  readonly deleting: ReadonlySet<string>;
  readonly indexing: ReadonlySet<string>;
}

export type Mark = (name: keyof Marks, keys: readonly string[], on: boolean) => void;

export const NO_MARKS: Marks = { stopping: new Set(), stopAsked: new Set(), killAsked: new Set(), deleting: new Set(), indexing: new Set() };

export function marked(marks: Marks, name: keyof Marks, keys: readonly string[], on: boolean): Marks {
  const next = new Set(marks[name]);
  for (const key of keys) {
    if (on) next.add(key);
    else next.delete(key);
  }
  return { ...marks, [name]: next };
}

/** A set with the key, or without it when it had it: what is open. */
export function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}
