// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what a paste would put in is what was copied here. What the user
// copied is theirs: it would end up in a window, and in the next picture of it.
// The system counts how often the clipboard changed; what is in it is never
// read. Where nobody can tell, nothing is pasted.

import type { SystemHands } from './where';

/** A program puts what it copied there a moment after the keys, and some in several goes. */
const LOOK_MS = 80;
const LOOKS = 8;

export class Clipboard {
  readonly #hands: Pick<SystemHands, 'clipboardCount'>;
  readonly #sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  #ours: { app: string; count: number } | null = null;

  constructor(hands: Pick<SystemHands, 'clipboardCount'>, sleep: (ms: number, signal: AbortSignal) => Promise<void>) {
    this.#hands = hands;
    this.#sleep = sleep;
  }

  forget(): void {
    this.#ours = null;
  }

  async count(): Promise<number | null> {
    return await this.#hands.clipboardCount?.() ?? null;
  }

  /** The keys that copy were pressed: it is ours once it is not as it was `before`, and stays so. With nothing chosen nothing changes, and what is there is the user's. */
  async copied(app: string, before: number | null, signal: AbortSignal): Promise<void> {
    this.#ours = null;
    let last = before;
    for (let look = 0; look < LOOKS && last !== null; look += 1) {
      await this.#sleep(LOOK_MS, signal);
      const count = await this.count();
      if (count !== null && count !== before && count === last) {
        this.#ours = { app, count };
        return;
      }
      last = count;
    }
  }

  /** Whether it still has what was copied here, in this app. */
  async isOurs(app: string): Promise<boolean> {
    return this.#ours?.app === app && await this.count() === this.#ours.count;
  }
}
