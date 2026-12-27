// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what was done last changed anything in the window: the picture right
// before it beside the one after it. What did may be done again as often as it
// takes, as a long list is scrolled; of what did not, the user is asked, and is
// told that nothing changed only where that was looked at.

import type { HandAct } from '../hands/acts';
import type { Shot } from '../screen/shots';
import type { Caution } from './caution';
import type { Count } from './limits';
import { isUnchanged, isUnchangedBeside } from './same-place';

const MOST_STILL = 3;
const NOT_MOVED = 'done, and nothing moved: it goes no further that way, or that is not what scrolls';

export class Changes {
  readonly #count: Pick<Count, 'moved'>;
  readonly #caution: Pick<Caution, 'amend'>;
  /** What was done last, or null for a wait, and the picture right before it. */
  #last: { act: HandAct | null; before: Shot } | null = null;
  /** The scrolls in a row that moved nothing. */
  #scrolls = 0;
  /** What was done last changed nothing, nor did what was waited for since. */
  isStill = false;

  constructor(count: Pick<Count, 'moved'>, caution: Pick<Caution, 'amend'>) {
    this.#count = count;
    this.#caution = caution;
  }

  /** One more scroll would be one too many of those that move nothing. */
  get isStuck(): boolean {
    return this.#scrolls >= MOST_STILL;
  }

  done(act: HandAct | null, before: Shot): void {
    this.#last = { act, before };
    if (act?.act !== 'scroll') this.#scrolls = 0;
  }

  /** The picture after it. */
  see(now: Shot): void {
    if (!this.#last) return;
    const { act, before } = this.#last;
    this.#last = null;
    const isSame = act?.act === 'scroll' ? isUnchanged(before, now, act) : isUnchangedBeside(before, now, act);
    this.isStill = isSame && (act !== null || this.isStill);
    if (!isSame) this.#count.moved();
    if (act?.act === 'scroll') this.#scrolled(isSame);
  }

  #scrolled(isStill: boolean): void {
    this.#scrolls = isStill ? this.#scrolls + 1 : 0;
    if (isStill) this.#caution.amend(NOT_MOVED);
  }
}
