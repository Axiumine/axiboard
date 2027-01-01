// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An order in a target, as a button gives it (focusOn new, commit, merged), is done once. The history keeps the target,
// so a view that comes back to it, as by Back, finds the order done and starts nothing.
import type { ViewTarget } from './contract';

/** The targets whose order is done, by their focusOn: the button that is pressed again gives another. */
const done = new WeakSet<object>();

/** Whether the order under `key` is to be done now: true once for each target. */
export function takeOrder(focusOn: ViewTarget['focusOn'], key: string): boolean {
  if (!focusOn?.[key] || done.has(focusOn)) return false;
  done.add(focusOn);
  return true;
}
