// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How far one control of the screen goes, whatever whoever thinks asks for: so
// many acts, so long, and the same one so many times in a row. Each says why it
// is over, in words for the user, or ''.

export const CONTROL_MINUTES = 15;
const MOST_ACTS = 40;
/** The same act this often in a row: nothing comes of it. */
const MOST_SAME = 3;
/** Acts in a row that could not be done: the window changes, or another one is in the way. */
const MOST_MISSED = 3;

const MINUTE_MS = 60_000;
export const NO_USE = 'Axiboard tried the same thing three times and nothing changed, so it stopped. Do this part yourself, or press Try again.';
/** The switch in the settings was turned off in the middle of it. */
export const TURNED_OFF = 'Using the mouse and the keyboard was turned off in Settings, so this step stopped.';
/** So was the one of the sessions that look, which ends all that is seen of the screen. */
export const LOOKING_OFF = 'Looking at the screen was turned off in Settings, so this step stopped too.';
const TOO_MANY = `The step was not done after ${MOST_ACTS} actions, so Axiboard stopped. Look at what was done before you press Try again.`;
export const overAfter = (minutes: number): string => `The ${minutes} minutes for this step are over. Try again gives it ${minutes} more.`;

export interface Clock {
  /** One that nobody can set back, and that may stand still while the computer sleeps. */
  steady: () => number;
  /** The one on the wall. */
  wall: () => number;
}

/** The time of one control, from the user's yes. A pause takes nothing off it. */
export class Time {
  readonly #clock: Clock;
  readonly #most: number;
  #from: { steady: number; wall: number } | null = null;

  constructor(clock: Clock, minutes: number) {
    this.#clock = clock;
    this.#most = minutes * MINUTE_MS;
  }

  /** Once: a second yes gives no more. */
  begin(): void {
    this.#from ??= { steady: this.#clock.steady(), wall: this.#clock.wall() };
  }

  /** By the clock that went further: one stands still in a sleep, and the other may be set back. */
  leftMs(): number {
    if (!this.#from) return this.#most;
    const gone = Math.max(this.#clock.steady() - this.#from.steady, this.#clock.wall() - this.#from.wall);
    return Math.max(0, this.#most - gone);
  }
}

export class Count {
  #acts = 0;
  #last = '';
  #same = 0;
  #missed = 0;

  /** Before each act, and each wait. */
  whyNot(act: unknown): string {
    this.#acts += 1;
    const says = JSON.stringify(act);
    this.#same = says === this.#last ? this.#same + 1 : 1;
    this.#last = says;
    if (this.#acts > MOST_ACTS) return TOO_MANY;
    return this.#same > MOST_SAME ? NO_USE : '';
  }

  /** The last act changed something, and may be done again. */
  moved(): void {
    this.#last = '';
  }

  done(): void {
    this.#missed = 0;
  }

  /** It could not be done; whether that was once too often. */
  missed(): boolean {
    this.#missed += 1;
    return this.#missed >= MOST_MISSED;
  }
}
