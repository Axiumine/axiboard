// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last things said to the voice, with what came of each, as the panel shows
// them. They are here and nowhere else: never on the disk, never in a log.

import type { VoiceTurn } from '../../common/ipc/voice-api';

const KEPT = 5;
/** The last ones, and the one whose list is still open: it is on the screen for as long as something can be chosen from it. */
const kept = (turns: readonly VoiceTurn[]): VoiceTurn[] => turns.filter(({ card }, at) => at >= turns.length - KEPT || card?.isChoice);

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
    this.#set([...this.#turns, { id: this.#last, said, action: '', name: '', outcome: '', state: 'working' as const, card: null }]);
    return this.#last;
  }

  /** One that is no longer kept is left alone. */
  change(id: number, change: Change): void {
    this.#set(this.#turns.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)));
  }

  /** It goes on, whatever was said after it: what comes of it is the last thing there is to see. */
  bringLast(id: number): void {
    this.#set([...this.#turns.filter((turn) => turn.id !== id), ...this.#turns.filter((turn) => turn.id === id)]);
  }

  #set(turns: readonly VoiceTurn[]): void {
    this.#turns = kept(turns);
    this.#changed(this.#turns);
  }
}
