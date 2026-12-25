// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A screen that is locked, where the system does not say so by itself (Linux):
// it is asked until it is unlocked (away-watch.ts).
import { AwayWatch } from './away-watch';

export interface LockWatchDeps {
  isLocked: () => Promise<boolean>;
  /** The screen was locked, or unlocked. */
  onChange: (isLocked: boolean) => void;
}

const EVERY_MS = 5000;

export class LockWatch extends AwayWatch {
  constructor({ isLocked, onChange }: LockWatchDeps) {
    super({ isAway: isLocked, everyMs: EVERY_MS, onChange });
  }
}
