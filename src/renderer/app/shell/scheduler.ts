// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app shell's polling chain (R22b): every timer of app/shell that repeats,
// in one place, with its period, started in the old app.js's order by the start<Module>()
// that owned it (running.ts, then status-bar.ts):
//
//   name             period                          started by
//   ---------------- ------------------------------- ------------------------------
//   active-sessions  3 s while a PTY runs, else 30 s  startRunning (re-armed by every
//                    (POLL_FAST_MS / POLL_IDLE_MS)     poll and by the paths that start
//                                                      a session)
//   time-ago         30 s                              startRunning
//   resources        15 s (RESOURCE_STATUS_MS)         startStatusBar
//   quota            5 min                             startStatusBar
//
// `every()` and `rearm()` call the page's setInterval/setTimeout when they are
// called (read then, so a test's fake clock is the one used), in the order the
// modules call them: the same timers, at the same moments, as before.

/** One repeating timer of the chain. */
export interface PollEntry {
  name: string;
  /** Its period in ms; for the active-sessions poll, the last delay it was armed with. */
  periodMs: number;
}

const chain: PollEntry[] = [];

function entry(name: string, periodMs: number): PollEntry {
  let found = chain.find((item) => item.name === name);
  if (!found) {
    found = { name, periodMs };
    chain.push(found);
  }
  found.periodMs = periodMs;
  return found;
}

/** Run `run` every `ms` (setInterval); returns the stop. */
export function every(name: string, ms: number, run: () => void): () => void {
  entry(name, ms);
  const id = setInterval(run, ms);
  return () => clearInterval(id);
}

const oneShots = new Map<string, ReturnType<typeof setTimeout>>();

/** (Re)arm the one-shot timer `name` to run `run` in `ms`: a timer already armed under that name is cleared first. */
export function rearm(name: string, ms: number, run: () => void): void {
  const armed = oneShots.get(name);
  if (armed) clearTimeout(armed);
  entry(name, ms);
  oneShots.set(name, setTimeout(run, ms));
}

/** The chain as it stands: the timers started so far, in the order they were first started. */
export function pollChain(): readonly PollEntry[] {
  return chain.map((item) => ({ ...item }));
}
