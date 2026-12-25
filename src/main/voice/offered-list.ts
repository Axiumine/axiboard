// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbered list on the screen, for "the second one". As with a question, a
// number counts only while the list is in front of the user, since a moment
// before it was said, and for a minute: "the second one" is said of many things.

import { whyNotHeard } from '../manage/confirmations';
import { Sight } from '../manage/sight';

/** How long there is to choose. */
export const LIST_MS = 60_000;

export type Picked = 'picked' | 'none' | 'too-soon' | 'not-in-sight';

export class OfferedList {
  readonly #now: () => number;
  #open: { count: number; since: number; sight: Sight; isToOpen: boolean } | null = null;

  constructor(now: () => number) {
    this.#now = now;
  }

  /** So many lines, from now; none takes the list away. `isToOpen`: each only leads to what there is, and starts nothing. */
  offer(count: number, isToOpen = false): void {
    this.#open = count > 0 ? { count, since: this.#now(), sight: new Sight(), isToOpen } : null;
  }

  /** Whoever says a number does no harm: it may come from a sound of the computer (levels.ts). */
  get isToOpen(): boolean {
    return this.#open?.isToOpen ?? false;
  }

  /** How many lines there are to pick from now. */
  count(): number {
    // The timer that takes it away runs late after the computer slept.
    if (this.#open && this.#now() >= this.#open.since + LIST_MS) this.#open = null;
    return this.#open?.count ?? 0;
  }

  /** A page shows all of it, with nothing over it, or does not any more. */
  inSight(page: number, isInSight: boolean): void {
    this.#open?.sight.tell(page, isInSight, this.#now());
  }

  /** The line said at `at`: it can be picked once. */
  pick(place: number, at: number): Picked {
    if (place > this.count() || !this.#open) return 'none';
    const { since, sight } = this.#open;
    const why = at < since ? 'too-soon' : whyNotHeard(at, sight, this.#now());
    if (why) return why;
    this.#open = null;
    return 'picked';
  }
}
