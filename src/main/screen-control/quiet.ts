// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether somebody is at the mouse or the keyboard: whoever clicked "Allow", or
// "Do it", still has a hand on it, and is waited for before anything is done.

/** Nobody there for so long. */
export const QUIET_MS = 1500;
const LOOK_AGAIN_MS = 100;
/** Longer than this they are working at something. */
const MOST_UNQUIET_MS = 20_000;

export class Quiet {
  readonly #now: () => number;
  #touchedAt = 0;

  constructor(now: () => number) {
    this.#now = now;
  }

  touched(): void {
    this.#touchedAt = this.#now();
  }

  /** Counts from now on. `sleep` ends the call when it is over; `tooLong` is told when they do not leave. */
  async comes(sleep: (ms: number) => Promise<void>, tooLong: () => void): Promise<void> {
    const since = this.#now();
    this.touched();
    while (this.#now() - this.#touchedAt < QUIET_MS) {
      if (this.#now() - since > MOST_UNQUIET_MS) tooLong();
      await sleep(LOOK_AGAIN_MS);
    }
  }
}
