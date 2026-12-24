// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last things said to the voice, with what came of each, as the panel shows
// them. They are here and nowhere else: never on the disk, never in a log.

import type { VoiceTurn } from '../../common/ipc/voice-api';

const KEPT = 5;

export type Change = Partial<Omit<VoiceTurn, 'id' | 'said'>>;

export class Turns {
  readonly #changed: (turns: VoiceTurn[]) => void;
  #turns: VoiceTurn[] = [];
  #last = 0;

  constructor(changed: (turns: VoiceTurn[]) => void) {
    this.#changed = changed;
  }

  /** The newest last. */
  list(): VoiceTurn[] {
    return this.#turns;
  }

  begin(said: string): number {
    this.#last += 1;
    this.#set([...this.#turns, { id: this.#last, said, action: '', name: '', outcome: '', state: 'working' as const, card: null }].slice(-KEPT));
    return this.#last;
  }

  /** One that is no longer kept is left alone. */
  change(id: number, change: Change): void {
    this.#set(this.#turns.map(turn => (turn.id === id ? { ...turn, ...change } : turn)));
  }

  #set(turns: VoiceTurn[]): void {
    this.#turns = turns;
    this.#changed(turns);
  }
}
