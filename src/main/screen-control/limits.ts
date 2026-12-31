// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How far one control of the screen goes, whatever whoever thinks asks for: so
// many acts, and so long. Each says why it is over, in words for the user, or
// ''. The same act so many times in a row, with nothing changed, ends nothing:
// the user is asked about the next one.

import { providerLabel } from '../../../shared/src/settings-work';
import type { HandAct } from '../hands/acts';
import type { Next } from './next-act';

export const CONTROL_MINUTES = 15;
const MOST_ACTS = 40;
/** The same act this often in a row, with nothing changed: nothing comes of it. */
const MOST_SAME = 3;
/** What goes on from one thing to the next: a menu that is open is in no picture, and closes when the user clicks elsewhere to answer. */
const GOES_ON = new Set(['tab', 'up', 'down', 'left', 'right']);
/** Acts in a row that could not be done: the window changes, or another one is in the way. */
const MOST_MISSED = 3;

const MINUTE_MS = 60_000;
/** The switch in the settings was turned off in the middle of it. */
export const TURNED_OFF = 'Using the mouse and the keyboard was turned off in Settings, so this step stopped.';
/** So was the one of the sessions that look, which ends all that is seen of the screen. */
export const LOOKING_OFF = 'Looking at the screen was turned off in Settings, so this step stopped too.';
/** Who thinks is another now: who did gets nothing more. */
export const notTheirs = (provider: string): string => `Who thinks was changed in Settings › CLIs & sessions, so this step stopped and ${providerLabel(provider)} gets no more pictures. Try again goes on with your new choice.`;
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
  whyNot(): string {
    this.#acts += 1;
    return this.#acts > MOST_ACTS ? TOO_MANY : '';
  }

  /** It was done so often right before, and changed nothing. */
  isSame(what: HandAct | Next): boolean {
    return this.#same >= MOST_SAME && this.#last === JSON.stringify(what);
  }

  done(what: HandAct | Next): void {
    if (!('is' in what)) this.#missed = 0;
    if ('keys' in what && GOES_ON.has(what.keys.key)) {
      this.moved();
      return;
    }
    const says = JSON.stringify(what);
    this.#same = says === this.#last ? this.#same + 1 : 1;
    this.#last = says;
  }

  /** What was done last changed something, and may be done again. */
  moved(): void {
    this.#same = 0;
  }

  /** It could not be done; whether that was once too often. */
  missed(): boolean {
    this.#missed += 1;
    return this.#missed >= MOST_MISSED;
  }
}
