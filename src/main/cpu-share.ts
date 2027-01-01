// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How busy the processors of the whole computer are, for the Task Manager's measurement (app/process-usage-wiring.ts).

/** What os.cpus() says of a core: the milliseconds it spent in each state since the computer started. */
interface Core {
  times: { user: number; nice: number; sys: number; idle: number; irq: number };
}

interface Reading {
  at: number;
  idle: number;
  total: number;
}

/** A reading older than this says how busy the computer was, not how busy it is. */
const FRESH_MS = 60_000;

/**
 * The share is between two readings: the one of the measurement before, when there is a fresh one, else the start and the
 * end of this measurement. `begin` is called as it starts, and what it answers as it ends: 0 to 100, or null when no time
 * went by between the two.
 */
export function createCpuShare(cpus: () => readonly Core[], now: () => number): { begin: () => () => number | null } {
  let last: Reading | null = null;

  const read = (): Reading => {
    let idle = 0;
    let total = 0;
    for (const { times } of cpus()) {
      idle += times.idle;
      total += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    return { at: now(), idle, total };
  };

  return {
    begin() {
      const start = last && now() - last.at <= FRESH_MS ? last : read();
      return () => {
        const end = read();
        last = end;
        const total = end.total - start.total;
        return total > 0 ? Math.min(100, Math.max(0, Math.round(100 * (1 - (end.idle - start.idle) / total)))) : null;
      };
    },
  };
}
