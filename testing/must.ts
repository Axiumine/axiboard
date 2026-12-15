// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The value of a lookup in a test that must have found one: a missing element or call fails the test where it is
// asked for, with its name, in place of a TypeError further down.

/** `value`, or a thrown error naming `what` when there is none. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}
