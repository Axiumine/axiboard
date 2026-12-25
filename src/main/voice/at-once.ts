// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with no question, by how it was heard. With the microphone
// opened by hand, all that the table of levels leaves free. With the app's name
// alone, which a video can say too, less (levels.ts), and what begins something
// only now and then. There is one of these for all that is said: the words of
// the grammar and the tools of the model are counted together.

import type { OpenedBy } from '../listening/listener';
import { FREE_BY_NAME, type FreeChange } from './levels';

/** How long after one the name alone may have another. */
const EVERY_MS = 5 * 60_000;

export class AtOnce {
  readonly #last = new Map<FreeChange, number>();

  /** Whether it is done with no question, which counts as done. */
  may(action: FreeChange, by: OpenedBy): boolean {
    if (by === 'hand') return true;
    if (FREE_BY_NAME[action] !== 'now-and-then') return FREE_BY_NAME[action] === 'free';
    const now = Date.now();
    if (now - (this.#last.get(action) ?? -Infinity) < EVERY_MS) return false;
    this.#last.set(action, now);
    return true;
  }
}
