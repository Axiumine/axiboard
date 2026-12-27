// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';

// On Windows a file that another program has open (an antivirus reads each new
// one) cannot be replaced for a moment: it is tried again before giving up.

const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);
const WAITS_MS = [10, 20, 50, 100, 200];
const pause = (ms: number) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** Puts `from` in the place of `to`, whole. */
export function replaceFile(from: string, to: string, { rename = fs.renameSync, wait = pause }: { rename?: (from: string, to: string) => void; wait?: (ms: number) => void } = {}) {
  for (const ms of WAITS_MS) {
    try {
      rename(from, to);
      return;
    } catch (err) {
      if (!HELD.has(String((err as NodeJS.ErrnoException).code))) throw err;
      wait(ms);
    }
  }
  rename(from, to);
}
