// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was heard of the question a session asks, to know when what comes next is about another one, and to give a
// question the kind its CLI told a moment before. It is kept while the app runs, and never the words.
import { FINISHED_DELAY_MS } from '../session-alerts';
import type { AskedKind } from './asked-kind';

/** The flags of a live session that say it asks. */
export interface AskingSession {
  _titleAttention?: boolean;
  _statusAttention?: boolean;
}

/**
 * How a question is told: by a sign of the CLI's (its title, its status record, its registry) and by a notice with its
 * words, in either order, once each.
 */
export type Way = 'sign' | 'notice';

/** Null for what says too little to be told from a repetition: a notice with none of the phrases of a question. */
export function wayOf({ _statusAttention, _titleAttention }: AskingSession, isRaised: boolean, kind: AskedKind | null): Way | null {
  if (isRaised && (_statusAttention || (_titleAttention && kind === null))) return 'sign';
  return kind === null ? null : 'notice';
}

/** What is told of a question: how, the kind if the words say it, and when. */
interface Telling {
  way: Way | null;
  kind: AskedKind | null;
  at: number;
}

export class QuestionHeard {
  readonly #told = new Map<string, Set<Way>>();
  /** The last notice of a session that asked nothing yet. */
  readonly #ahead = new Map<string, Omit<Telling, 'way'>>();

  /**
   * A notice came while the session asks nothing. Codex says what it asks a moment before its title says that it does: it
   * is taken for that as long as the end of a turn waits to be one.
   */
  ahead(sessionId: string, notice: Omit<Telling, 'way'>): void {
    this.#ahead.set(sessionId, notice);
  }

  /**
   * The question is told, for the first time or once more: its kind, as far as it was said, and whether it is another one,
   * asked right after the one that was open. It is when that one was told this way already.
   */
  tell(sessionId: string, { way, kind, at }: Telling): { kind: AskedKind | null; isAnother: boolean } {
    const before = this.#told.get(sessionId) ?? new Set<Way>();
    const isAnother = way !== null && before.has(way);
    const told = isAnother ? new Set<Way>() : before;
    if (way) told.add(way);
    const ahead = this.#ahead.get(sessionId);
    const said = ahead && ahead.at >= at - FINISHED_DELAY_MS ? ahead.kind : null;
    if (said) told.add('notice');
    this.#ahead.delete(sessionId);
    this.#told.set(sessionId, told);
    return { kind: kind ?? said, isAnother };
  }

  /** It is answered, or its CLI is gone. */
  forget(sessionId: string): void {
    this.#told.delete(sessionId);
    this.#ahead.delete(sessionId);
  }

  rename(sessionId: string, newId: string): void {
    const told = this.#told.get(sessionId);
    const ahead = this.#ahead.get(sessionId);
    this.forget(sessionId);
    if (told) this.#told.set(newId, told);
    if (ahead) this.#ahead.set(newId, ahead);
  }
}
