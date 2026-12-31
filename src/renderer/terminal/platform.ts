// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's platform (the classic terminal script's global `isMac`, which
// other modules read too): whether the app runs on macOS, from window.api, read
// once when first asked (isMac()).

import { maybe } from '../../common/maybe';

let mac: boolean | null = null;

/** Whether window.api says the app runs on macOS, now. */
export function platformIsMac(): boolean {
  // A page without the preload (a test's) has no window.api: not macOS.
  return typeof window !== 'undefined' && maybe(window.api)?.platform === 'darwin';
}

/** isMac: the platform as the page took it the first time (macOS key bindings). */
export function isMac(): boolean {
  if (mac === null) mac = platformIsMac();
  return mac;
}
