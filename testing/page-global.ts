// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A test world's global of a name (a classic script's lexical `const`/`let`, or window.X), read when called, for
// the test helpers that stand for the page's old globals (R23g deleted app/legacy.ts, which read them in the page).

import { byName } from './must';

/** The page's global `name` as it is now, or undefined when the world has none. */
export function pageGlobal<T = unknown>(name: string, ...like: T[]): T | undefined; // `like`: never given, the caller states T
export function pageGlobal(name: string): unknown {
  const win = typeof window === 'undefined' ? undefined : byName(window);
  if (win && win[name] !== undefined) return win[name];
  try {
    // Indirect eval runs in the global scope, where a classic script's lexical globals are.
    const found: unknown = globalThis.eval(`typeof ${name} === 'undefined' ? undefined : ${name}`);
    return found;
  } catch {
    return undefined;
  }
}
