// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api where a member may be missing: a window without that part of the preload, or a test's world that gives
// some of it. A member is looked up as `optionalApi()?.name?.(...)`, at each call.
import type { WindowApi } from '../../common/ipc/types';

/** The preload's api as far as a page may lack some of it, or all of it. */
export function optionalApi(): Partial<WindowApi> | undefined {
  return window.api;
}
