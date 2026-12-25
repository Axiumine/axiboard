// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Waits until the user has the window of the app in front of them. A picture is
// taken only then: what is found in it can be marked, and the two pictures of a
// look are of a window in the same state, with the same colours.

import { quoted } from '../manage/confirm-text';
import type { SeenWindow } from '../screen/eyes';
import type { InFront as Found, NotYet } from '../screen/front';
import type { Looker } from '../screen/gate';
import type { Looks } from '../screen/looks';
import type { Shot } from '../screen/shots';
import { refuse } from '../session-control-messages';

/** How long the user has for it, and how often it is looked for. */
const FRONT_SECONDS = 20;
const LOOK_MS = 200;
/** Before another picture of the same: a cursor blinks about twice a second. */
const SAME_MS = 150;

export interface Clock { now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void> }

interface InFrontDeps {
  looks: Pick<Looks, 'shoot' | 'findInFront'>;
  looker: Looker;
  app: string;
  signal: AbortSignal;
  clock: Clock;
  /** Ends the call for a window that is never looked at. */
  check: (window: SeenWindow) => void;
  /** What the user has to do for it to go on; '' once there is nothing. */
  waits: (what: string) => void;
}

/** What the window is waited for. */
interface For { behind: string; covered: string; nothing: string }

/** To look for the place in it. */
export const toLook = (app: string): For => ({
  behind: `Bring ${quoted(app)} to the front: Axiboard looks as soon as it is there.`,
  covered: `A window of Axiboard is over ${quoted(app)}. Move it aside: Axiboard looks as soon as it is.`,
  nothing: 'nothing was looked at',
});
/** To mark the place that was found. */
export const toMark = (app: string): For => ({
  behind: `The place is found. Bring ${quoted(app)} to the front, and Axiboard marks it.`,
  covered: `The place is found, and a window of Axiboard is over ${quoted(app)}. Move it aside, and Axiboard marks it.`,
  nothing: 'nothing was drawn',
});

export class InFront {
  readonly #deps: InFrontDeps;

  constructor(deps: InFrontDeps) {
    this.#deps = deps;
  }

  /** A picture of the window as the user works in it; ends the call when it does not come. */
  async shoot(what: For): Promise<Shot> {
    const until = this.#deps.clock.now() + FRONT_SECONDS * 1000;
    for (;;) {
      await this.#wait(what, until);
      const shot = await this.#shoot();
      // It may have gone behind another one as the picture was taken.
      const { why } = await this.#find();
      if (why === null) return shot;
      this.#checkTime(why, what, until);
    }
  }

  /** Another one, a moment later. */
  async again(): Promise<Shot> {
    await this.#deps.clock.sleep(SAME_MS, this.#deps.signal);
    return this.#shoot();
  }

  #shoot(): Promise<Shot> {
    const { looks, looker, app, signal } = this.#deps;
    return looks.shoot(looker, app, signal);
  }

  #find(): Promise<Found> {
    const { looks, looker, app, signal } = this.#deps;
    return looks.findInFront(looker, app, signal);
  }

  async #wait(what: For, until: number): Promise<void> {
    const { clock, signal, check, waits } = this.#deps;
    for (;;) {
      const { window, why } = await this.#find();
      waits(why === null ? '' : what[why]);
      if (window) {
        check(window);
        return;
      }
      this.#checkTime(why, what, until);
      await clock.sleep(LOOK_MS, signal);
    }
  }

  #checkTime(why: NotYet, { nothing }: For, until: number): void {
    if (this.#deps.clock.now() < until) return;
    const app = quoted(this.#deps.app);
    refuse(why === 'behind'
      ? `The window of ${app} did not come to the front in ${FRONT_SECONDS} seconds, so ${nothing}. Ask again.`
      : `A window of Axiboard stayed over ${app}, so ${nothing}. Move it aside, then ask again.`);
  }
}
