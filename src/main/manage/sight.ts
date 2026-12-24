// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which windows show all of a text now, and since when: what is asked of the
// user (confirmations.ts), or a plan (plan-proposals.ts). A window says it again
// and again while it does (views/confirmations/answer-guards.ts), and takes it
// back when something covers the text. One that says nothing for a while, as it
// was closed, reloaded or is stuck, shows it no more.

/** How long what a window said holds: it says it every quarter of a second. */
export const FRESH_MS = 1500;

export class Sight {
  readonly #pages = new Map<number, { since: number; last: number }>();

  /** A page of the app shows all of it, or does not any more. */
  tell(page: number, isInSight: boolean, now: number): void {
    const known = this.#pages.get(page);
    if (!isInSight) this.#pages.delete(page);
    else if (known && now - known.last <= FRESH_MS) known.last = now;
    else this.#pages.set(page, { since: now, last: now });
  }

  /** Since when a page has shown it without a break until now; null while none does. */
  since(now: number): number | null {
    const showing = [...this.#pages.values()].filter(({ last }) => now - last <= FRESH_MS).map(({ since }) => since);
    return showing.length ? Math.min(...showing) : null;
  }
}
