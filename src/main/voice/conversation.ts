// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One conversation with the voice, as far as the main process must know it:
// whether a text others wrote came in, and what the model may name. It is given
// references ("s1") in the place of ids and titles: a title is its session's
// own words, and an id is nothing it can say aloud. Both end with it.

import type { Answers } from '../../common/ipc/confirmations-api';
import { OthersText, OwnWords, type VoiceAnswer } from './answers';
import type { OpenedBy } from '../listening/listener';
import { answersFor, type AskedAction, type FreeChange } from './levels';
import type { Heard } from './permissions';
import { Said, type Stems } from './said';

const LETTERS = { session: 's', project: 'p', file: 'f', phase: 'h', todo: 't', item: 'i' } as const;
export type RefKind = keyof typeof LETTERS;
export type Ref = `${(typeof LETTERS)[RefKind]}${number}`;

/** What a model wants done with no question, for the user's words to be held against. */
export interface Wanted {
  /** The words by which a user asks for it. */
  action: Stems;
  /** What it is done to, as the model gives it; undefined for what is in front of the user, null for what is done to nothing. */
  to: string | null | undefined;
  /** What is written there. */
  text?: string;
  /** What else the model gives. */
  choices?: readonly string[];
}

/** What a search found, by the ids the app knows it by. */
export interface Found {
  kind: RefKind;
  id: string;
}

export class VoiceConversation {
  readonly #raised: () => void;
  readonly #refs = new Map<string, Ref>();
  readonly #found = new Map<string, Found>();
  readonly #requests = new Set<string>();
  readonly #chosen = new Set<string>();
  #said = new Said();
  #by: OpenedBy = 'name';
  #hasOthersText = false;
  /** One came in since the user said something. */
  #hasJustRead = false;
  #work: AbortSignal | null = null;

  /** `raised`: what was asked before, and is still open, now takes a click only. */
  constructor(raised: () => void) {
    this.#raised = raised;
  }

  /** What the user said, that the model hears next, with the microphone opened so. */
  hears(said: string, by: OpenedBy): void {
    this.#said = new Said(said);
    this.#by = by;
    this.#hasJustRead = false;
  }

  /** The user chose it among several. */
  userChose(ref: string): void {
    this.#chosen.add(ref);
  }

  /** The model works for the user until this says that they stopped it. */
  worksUntil(signal: AbortSignal): void {
    this.#work = signal;
  }

  isStopped(): boolean {
    return this.#work?.aborted === true;
  }

  /** What the user said last. */
  get said(): Said {
    return this.#said;
  }

  /** How the microphone that heard it was opened. */
  get by(): OpenedBy {
    return this.#by;
  }

  /** How sure it is that what is done now is the user's wish. */
  get heard(): Heard {
    return { by: this.#by, hasOthersText: this.#hasOthersText };
  }

  /** Whether what a model gives is the user's: they said it, or chose it. */
  isFromUser(given: string): boolean {
    return this.#chosen.has(given) || this.#said.has(given);
  }

  /**
   * Whether the user asked for this themselves, just now: what is free is done with no question only then. Never right
   * after a text of others, which may have told the model to say so; and what is written never after one, in all the conversation.
   */
  isAskedFor(wanted: Wanted): boolean {
    const { action, text, choices = [] } = wanted;
    if (this.#hasJustRead || !this.#said.mayAsk() || !this.#said.names(action)) return false;
    if (text !== undefined && (this.#hasOthersText || !this.#said.quotes(text))) return false;
    return choices.every((choice) => this.isFromUser(choice)) && this.#isWhereTheySaid(wanted);
  }

  /** Whether it is done to what the user named; or, when the model names nothing, whether they named nothing either. */
  #isWhereTheySaid({ action, to, text = '', choices = [] }: Wanted): boolean {
    if (to === undefined) return this.#said.isAllExpected(action, [text, ...choices]);
    return to === null || this.isFromUser(to);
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
    return OwnWords.of({ match: all.length > 1 ? 'many' : 'one', found: all.map((one) => ({ ref: this.refOf(one), kind: one.kind })) });
  }
}
