// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value checked against a type guard where the code would otherwise assert its type: a wrong one is an error here,
// and not something odd further on.

/** `value` as the type `is` proves it to be; a TypeError that names `what` when it is not. */
export function narrowed<T>(value: unknown, is: (candidate: unknown) => candidate is T, what: string): T {
  if (!is(value)) throw new TypeError(`Not ${what}`);
  return value;
}
