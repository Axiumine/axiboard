// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the program that sees holds open because a phone signed for it, as far as
// the app knows: so that it asks for no Touch ID where there is nothing to
// unlock. The program goes by its own count, and refuses what this has wrong.

import type { Wanted } from './eyes';

/** What a yes that is signed is for. `app`: null for the whole display. */
export interface Wish {
  app: string | null;
  /** The mouse and the keyboard too. */
  hands: boolean;
  minutes: number;
}

/** The program's own time began a little before this one's. */
const EARLY_MS = 2000;

export class SignedFor {
  private readonly now: () => number;
  private open: (Wish & { until: number })[] = [];

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  add(wish: Wish): void {
    this.open.push({ ...wish, until: this.now() + wish.minutes * 60_000 - EARLY_MS });
  }

  /** Whether nothing has to be unlocked for this. What the user picks in a dialog of the system is no such thing. */
  has(wanted: Wanted, isToAct: boolean): boolean {
    if (wanted.kind === 'picked') return false;
    const app = wanted.kind === 'app' ? wanted.app : null;
    return this.open.some((wish) => wish.until > this.now() && wish.app === app && (wish.hands || !isToAct));
  }

  /** What was signed for an app, or for all that is on the screen. */
  remove(app: string | null): void {
    this.open = this.open.filter((wish) => wish.app !== app);
  }

  clear(): void {
    this.open = [];
  }
}
