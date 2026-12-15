// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value a test needs: the test fails with a message when it is not there (a lookup that found nothing), instead of a
// non-null assertion, which the lint rules forbid.

/** `value`, or an error naming what was missing. */
export function need<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`the test needs a ${what}, and there is none`);
  return value;
}
