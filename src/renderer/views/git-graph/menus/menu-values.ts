// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values the Git Graph's menus look at before they use them (menus.ts and menu-suggestions.ts).

/** A set of keys, as far as it is asked here: it says what it has. */
export const isKeySet = (keys: unknown): keys is { has(key: unknown): boolean } => typeof keys === 'object' && keys !== null && 'has' in keys && typeof keys.has === 'function';

/** An icon of the page (PICONS): a function of its size. */
export const isMenuIcon = (icon: unknown): icon is (size: number) => string => typeof icon === 'function';

/** A branch name in an address ('undefined' when there is none, as encodeURIComponent writes it). */
export const encoded = (branch: string | undefined): string => encodeURIComponent(String(branch));
