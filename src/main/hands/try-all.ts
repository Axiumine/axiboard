// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Letting go of what is down: each thing by itself, so that one that cannot be
// done does not keep the others down.

export function tryAll(steps: readonly (() => void)[]): void {
  for (const step of steps) {
    try {
      step();
    } catch {
      /* What the system has no key for was not pressed either. */
    }
  }
}
