// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One conversation with the voice, as far as the main process must know it:
// whether a text others wrote came in, and what the model may name. It is given
// references ("s1") in the place of ids and titles: a title is its session's
// own words, and an id is nothing it can say aloud. Both end with it.

import type { Answers } from '../../common/ipc/confirmations-api';
import { OthersText, OwnWords, type VoiceAnswer } from './answers';
import { answersFor, type AskedAction, type FreeChange } from './levels';
import { plain } from './words';

/** How many empty sessions a model opens in a conversation before the user is asked about each. */
const EMPTY_SESSIONS = 3;

/** Shorter than this, a word is found in many others. */
const WHOLE = 5;
const joined = (words: string): string => words.replaceAll(' ', '');

const LETTERS = { session: 's', project: 'p', file: 'f', phase: 'h', todo: 't', item: 'i' } as const;
export type RefKind = keyof typeof LETTERS;
export type Ref = `${(typeof LETTERS)[RefKind]}${number}`;

/** How much of an action the user said themselves: all that is in it, that it be done and to what, or not even that. */
export type Theirs = 'all' | 'action' | 'nothing';

/** What a search found, by the ids the app knows it by. */
export interface Found { kind: RefKind; id: string }

export class VoiceConversation {
  readonly #raised: () => void;
  readonly #refs = new Map<string, Ref>();
  readonly #found = new Map<string, Found>();
  readonly #requests = new Set<string>();
  readonly #chosen = new Set<string>();
  #said = '';
  #hasOthersText = false;
  /** One came in since the user said something. */
  #hasJustRead = false;
  #emptySessions = 0;

  /** `raised`: what was asked before, and is still open, now takes a click only. */
  constructor(raised: () => void) {
    this.#raised = raised;
  }

  /** What the user said, that the model hears next. */
  hears(said: string): void {
    this.#said = ` ${plain(said)} `;
    this.#hasJustRead = false;
  }

  /** The user chose it among several. */
  userChose(ref: string): void {
    this.#chosen.add(ref);
  }

  /** Whether what a model gives is the user's: they said it, or chose it. The words may have been heard apart, as "open code". */
  isFromUser(given: string): boolean {
    const words = plain(given);
    if (this.#chosen.has(given)) return true;
    return words !== '' && (this.#said.includes(` ${words} `) || (words.length >= WHOLE && joined(this.#said).includes(joined(words))));
  }

  /** Whether the user said one of these: the beginning of a word, or of several, as `plain` writes them. */
  names(any: readonly string[]): boolean {
    return any.some(beginning => this.#said.includes(` ${beginning}`));
  }

  /** How much of something the model wants done the user said just now. `thing`: what they call it, if it is not the one in front of them. */
  howMuchSaid({ action, thing, text = '' }: { action: readonly string[]; thing: string | undefined; text?: string }): Theirs {
    if (!this.names(action) || (thing !== undefined && !this.isFromUser(thing))) return 'nothing';
    const said = new Set(this.#said.split(' '));
    return plain(text).split(' ').every(word => said.has(word)) ? 'all' : 'action';
  }

  /**
   * Whether something free is done with no question: only what the user asked for. Words of the model's own may be in it
   * as long as no text of others was read, which may have told it what to write; right after one, nothing is free.
   */
  doesAtOnce(theirs: Theirs): boolean {
    if (this.#hasJustRead || theirs === 'nothing') return false;
    return theirs === 'all' || !this.#hasOthersText;
  }

  /** How the yes to an action may be given now. */
  answersFor(action: AskedAction | FreeChange): Answers {
    return answersFor(action, this.#hasOthersText);
  }

  /** What the model gets of an answer. A text others wrote raises what is asked before the model has it. */
  tell(answer: VoiceAnswer): unknown {
    if (answer instanceof OthersText) this.othersTextComesIn();
    return answer.value;
  }

  /** It never goes back: a new conversation starts without. */
  othersTextComesIn(): void {
    this.#hasJustRead = true;
    if (this.#hasOthersText) return;
    this.#hasOthersText = true;
    this.#raised();
  }

  /** Whether the model may open one more empty session without a question. It counts as opened. */
  mayOpenEmpty(): boolean {
    if (this.#emptySessions >= EMPTY_SESSIONS) return false;
    this.#emptySessions += 1;
    return true;
  }

  /** The user is asked something for it: only this conversation is told what became of it. */
  asked(requestId: string): void {
    this.#requests.add(requestId);
  }

  hasAsked(requestId: string): boolean {
    return this.#requests.has(requestId);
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

  /** The project a model names in a plan: by its reference, or by what the user said, which is looked for as it is. */
  projectNamed(given: string): string {
    const found = this.resolve(given);
    return found?.kind === 'project' ? found.id : given;
  }

  /** What `find` gives the model: how many there are, and a reference for each, never how they are called. The user sees that. */
  found(all: readonly Found[]): OwnWords {
    if (!all.length) return OwnWords.of({ match: 'none' });
    return OwnWords.of({ match: all.length > 1 ? 'many' : 'one', found: all.map(one => ({ ref: this.refOf(one), kind: one.kind })) });
  }
}
