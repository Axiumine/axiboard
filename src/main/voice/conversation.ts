// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One conversation with the voice, as far as the main process must know it:
// whether a text others wrote came in, and what the model may name. It is given
// references ("s1") in the place of ids and titles: a title is its session's
// own words, and an id is nothing it can say aloud. Both end with it.

import type { Answers } from '../../common/ipc/confirmations-api';
import { OthersText, OwnWords, type VoiceAnswer } from './answers';
import { answersFor, type AskedAction } from './levels';

const LETTERS = { session: 's', project: 'p', file: 'f', phase: 'h', todo: 't' } as const;
export type RefKind = keyof typeof LETTERS;
export type Ref = `${(typeof LETTERS)[RefKind]}${number}`;

/** What a search found, by the ids the app knows it by. */
export interface Found { kind: RefKind; id: string }

export class VoiceConversation {
  readonly #raised: () => void;
  readonly #refs = new Map<string, Ref>();
  readonly #found = new Map<string, Found>();
  #hasOthersText = false;

  /** `raised`: what was asked before, and is still open, now takes a click only. */
  constructor(raised: () => void) {
    this.#raised = raised;
  }

  /** How the yes to an action may be given now. */
  answersFor(action: AskedAction): Answers {
    return answersFor(action, this.#hasOthersText);
  }

  /** What the model gets of an answer. A text others wrote raises what is asked before the model has it. */
  tell(answer: VoiceAnswer): unknown {
    if (answer instanceof OthersText) this.othersTextComesIn();
    return answer.value;
  }

  /** It never goes back: a new conversation starts without. */
  othersTextComesIn(): void {
    if (this.#hasOthersText) return;
    this.#hasOthersText = true;
    this.#raised();
  }

  /** What the model calls a thing by, the same each time. */
  refOf({ kind, id }: Found): Ref {
    const key = `${kind} ${id}`;
    const ref = this.#refs.get(key) ?? (`${LETTERS[kind]}${this.#refs.size + 1}` as const);
    this.#refs.set(key, ref);
    this.#found.set(ref, { kind, id });
    return ref;
  }

  /** What a reference of this conversation is, or null. */
  resolve(ref: string): Found | null {
    return this.#found.get(ref) ?? null;
  }

  /** What `find` gives the model: how many there are, and a reference for each, never how they are called. The user sees that. */
  found(all: readonly Found[]): OwnWords {
    if (!all.length) return OwnWords.of({ match: 'none' });
    return OwnWords.of({ match: all.length > 1 ? 'many' : 'one', found: all.map(one => ({ ref: this.refOf(one), kind: one.kind })) });
  }
}
