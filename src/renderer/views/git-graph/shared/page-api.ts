// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api, which the Git Graph's views read when called (a method is called through the object, so its `this` is kept).

/** window.api, loosely. */
export type PageApi = Record<string, ((...args: unknown[]) => unknown) | undefined>;

export function pageApi(): PageApi | undefined {
  return typeof window === 'undefined' ? undefined : (window as unknown as { api?: PageApi }).api;
}
