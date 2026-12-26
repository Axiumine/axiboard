// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Fixtures patched as a test writes them, under the strict options.

/** `T` with any property left out, or given as undefined. */
export type Loose<T> = { [K in keyof T]?: T[K] | undefined };

/** `base` with `patch` laid over it, a property the patch gives as undefined being taken away (the strict options tell absent from undefined). */
export function merged<T extends object>(base: T, patch: Loose<T>): T {
  const out = { ...base, ...patch };
  for (const key of Object.keys(out)) {
    const held: unknown = Reflect.get(out, key);
    if (held === undefined) Reflect.deleteProperty(out, key);
  }
  return out;
}
