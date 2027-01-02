// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { jest } from '@jest/globals';

/** What waits a second or more never happens: a line that goes by itself, a list read again later. Nothing is left running when the tests end. */
export function skipLongTimers(): void {
  const real = globalThis.setTimeout;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => (ms && ms >= 1000 ? 0 : real(run, ms))) as typeof setTimeout);
}
