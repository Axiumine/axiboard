// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An answer seen as a page must see it, where its type says it is always there.

/** `value`, which main may not have answered (an older preload, a failed call) whatever its type says: the overload says so. */
function maybe<T>(value: T): T | null | undefined;
function maybe(value: unknown): unknown {
  return value;
}

/** The members of T, each one optional and, where an answer lacks it, undefined (exactOptionalPropertyTypes). */
type Optional<T> = { [K in keyof T]?: T[K] | undefined };

export { maybe };
export type { Optional };
