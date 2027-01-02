// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value the code has just made or found, where it would otherwise assert that it is there.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

/** `value`; a TypeError that names `what` when it is not there. */
function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new TypeError(`No ${what}`);
  return value;
}

export { present };
