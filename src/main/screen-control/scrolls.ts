// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a scroll moved anything. One that did may be done again, as often as
// a long list needs; of those that did not, only so many in a row.

import type { HandAct } from '../hands/acts';
import type { Shot } from '../screen/shots';
import type { Caution } from './caution';
import type { Count } from './limits';
import { isUnchanged } from './same-place';

const MOST_STILL = 3;
export const STUCK = 'Axiboard scrolled three times and nothing moved, so it stopped. Do this part yourself, or press Try again.';
const NOT_MOVED = 'done, and nothing moved: it goes no further that way, or that is not what scrolls';

export class Scrolls {
  readonly #count: Pick<Count, 'moved'>;
  readonly #caution: Pick<Caution, 'amend'>;
  #seen: Shot | null = null;
  #scroll: HandAct | null = null;
  #still = 0;

  constructor(count: Pick<Count, 'moved'>, caution: Pick<Caution, 'amend'>) {
    this.#count = count;
    this.#caution = caution;
  }

  done(act: HandAct): void {
    this.#scroll = act.act === 'scroll' ? act : null;
    if (!this.#scroll) this.#still = 0;
  }

  /** With the picture after the last act: whether it was one scroll too many of those that move nothing. */
  isStuck(now: Shot): boolean {
    const [before, scroll] = [this.#seen, this.#scroll];
    this.#seen = now;
    this.#scroll = null;
    if (!before || !scroll) return false;
    this.#still = isUnchanged(before, now, scroll) ? this.#still + 1 : 0;
    if (this.#still) this.#caution.amend(NOT_MOVED);
    else this.#count.moved();
    return this.#still >= MOST_STILL;
  }
}
