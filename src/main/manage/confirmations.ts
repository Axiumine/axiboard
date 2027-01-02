// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions Axiboard asks the user before a tool does what starts a
// command, leaves the computer or cannot be taken back. A window or a paired
// phone answers, and the first answer wins. Only a yes is a yes: no answer in
// time, a cancelled call, a closed session and the app that quits are a no.
// The words of a question are the main process's, never an agent's.
//
// A question says whether a spoken yes may answer it, and whether it is for the
// computer alone: no phone then reads it, or answers it. One about the screen of
// a Mac may also be answered by a phone that signs its yes (remote-screen-yes.ts),
// and by no other device. Each way of answering is a method of its own, so that
// whoever answers says which it is.

import { randomUUID } from 'node:crypto';
import type { Answers, Confirmation, ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { Wish } from '../screen/signed-for';
import { Sight } from './sight';

/** How long a question waits: a tool call may not take much longer. */
export const ANSWER_MS = 570_000;
/** How long a question must have been in sight before a yes to it begins to be said: what the Allow button waits too. */
export const SPOKEN_WAIT_MS = 1000;

export type Outcome = 'yes' | 'no' | 'timeout' | 'cancelled' | 'closed';

/** What became of a spoken answer. 'too-soon': it began before the question could be read. 'not-in-sight': no window in front of the user shows all of it. */
export type SpokenAnswer = 'taken' | 'not-open' | 'click-only' | 'too-soon' | 'not-in-sight';

export interface Question {
  sessionId: string;
  /** The name of the session that asks. */
  from: string;
  /** The name of who asks, when it is not a session: an app outside Axiboard (external/), or the voice (voice/). */
  client?: string;
  /** The project that app asks about: it has none of its own. */
  projectId?: string;
  tool: string;
  title: string;
  details: ConfirmationDetail[];
  /** How it may be answered; left out, with a click. */
  answers?: Answers;
  /** 'computer': no paired phone hears of it, or answers it. Left out, every device does. */
  where?: 'computer';
  /** What a phone may sign for to say yes: the question is then for the computer and for such a phone. */
  wish?: Wish;
}

export interface Asked {
  /** To answer it, or to speak of it, before its answer is there. */
  id: string;
  answer: Promise<Outcome>;
}

interface ConfirmationsDeps {
  /** The open questions changed. */
  changed: (open: Confirmation[]) => void;
  now?: () => number;
}

interface Open {
  question: Confirmation;
  wish: Wish | null;
  sight: Sight;
  settle: (outcome: Outcome) => void;
}

/** Why a yes that began to be said then is not one to what `sight` is of, which must be in sight since a while before, and still; null when it is. */
export function whyNotHeard(spokenAt: number, sight: Sight, now: number): 'not-in-sight' | 'too-soon' | null {
  const since = sight.since(now);
  if (since === null) return 'not-in-sight';
  return spokenAt >= since + SPOKEN_WAIT_MS && spokenAt <= now ? null : 'too-soon';
}

/** Whether any paired phone may hear of a question, and answer it. */
export const isForPhones = ({ where }: { readonly where?: unknown }): boolean => where === undefined;

export class Confirmations {
  private readonly deps: ConfirmationsDeps;
  private readonly open = new Map<string, Open>();

  constructor(deps: ConfirmationsDeps) {
    this.deps = deps;
  }

  list(): Confirmation[] {
    return [...this.open.values()].map((entry) => entry.question);
  }

  /** Those a paired phone may hear of. */
  forPhones(): Confirmation[] {
    return this.list().filter(isForPhones);
  }

  /** Those that a phone may sign for, without what is for who is at the computer. */
  toSign(): Confirmation[] {
    return this.list()
      .filter(({ where }) => where === 'signed')
      .map((question) => ({ ...question, details: question.details.filter(({ here }) => !here) }));
  }

  /** What a phone has to sign for to say yes; null when the question is not open, or takes no such yes. */
  wishOf(id: string): Wish | null {
    return this.stillOpen(id)?.wish ?? null;
  }

  /** Asks the user; null when the session already has a question open. */
  request({ wish, ...question }: Question, { timeoutMs = ANSWER_MS, signal }: { timeoutMs?: number; signal?: AbortSignal } = {}): Asked | null {
    if (this.list().some((other) => other.sessionId === question.sessionId)) return null;
    const id = randomUUID();
    if (signal?.aborted) return { id, answer: Promise.resolve('cancelled') };
    const askedAt = this.now();
    const answer = new Promise<Outcome>((resolve) => {
      const cancelled = () => {
        this.settle(id, 'cancelled');
      };
      const timer = setTimeout(() => {
        this.settle(id, 'timeout');
      }, timeoutMs);
      signal?.addEventListener('abort', cancelled, { once: true });
      this.open.set(id, {
        question: { ...question, ...(wish ? { where: 'signed' as const } : {}), id, askedAt, expiresAt: askedAt + timeoutMs },
        wish: wish ?? null,
        sight: new Sight(),
        settle: (outcome) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', cancelled);
          resolve(outcome);
        },
      });
    });
    this.tell();
    return { id, answer };
  }

  /** The user's answer, with a click on the computer; false when the question is not open any more. */
  answer(id: string, yes: boolean): boolean {
    return !!this.stillOpen(id) && this.settle(id, yes ? 'yes' : 'no');
  }

  /** The same from a paired phone; false also for a question it never heard of. */
  answerFromPhone(id: string, yes: boolean): boolean {
    const entry = this.stillOpen(id);
    return !!entry && isForPhones(entry.question) && this.answer(id, yes);
  }

  /** The same from a phone that may sign. A yes comes here only once the program that sees has found it signed (screen/signed-yes.ts). */
  answerSigned(id: string, yes: boolean): boolean {
    return this.wishOf(id) !== null && this.answer(id, yes);
  }

  /**
   * An answer that was said, which began at `spokenAt`. A yes counts only where
   * the question takes one, and while a window shows all of it, since a moment
   * before: one that was already being said is a yes to something else.
   */
  answerByVoice(id: string, yes: boolean, spokenAt: number): SpokenAnswer {
    const entry = this.stillOpen(id);
    if (!entry) return 'not-open';
    const { answers, askedAt } = entry.question;
    if (answers !== 'voice-or-click') return 'click-only';
    const now = this.now();
    const isAfterIt = spokenAt >= askedAt && spokenAt <= now;
    const why = isAfterIt && yes ? whyNotHeard(spokenAt, entry.sight, now) : null;
    if (!isAfterIt || why) return why ?? 'too-soon';
    this.answer(id, yes);
    return 'taken';
  }

  /** From now on only a click answers what is open of who asks: a text others wrote came into the conversation. */
  clickOnly(sessionId: string): void {
    const entry = [...this.open.values()].find(({ question }) => question.sessionId === sessionId && question.answers === 'voice-or-click');
    if (!entry) return;
    entry.question = { ...entry.question, answers: 'click' };
    this.tell();
  }

  /** A page shows all of a question, with nothing over it, or does not any more (sight.ts). */
  inSight(id: string, page: number, isInSight: boolean): void {
    this.stillOpen(id)?.sight.tell(page, isInSight, this.now());
  }

  sessionClosed(sessionId: string): void {
    this.closeThose((question) => question.sessionId === sessionId);
  }

  closeAll(): void {
    this.closeThose(() => true);
  }

  /** A session changed its id: its question goes with it. */
  rekey(from: string, to: string): void {
    const found = [...this.open.values()].find((entry) => entry.question.sessionId === from);
    if (!found) return;
    found.question = { ...found.question, sessionId: to };
    this.tell();
  }

  /** The question, unless its time is over: a timer runs late after the computer slept. */
  private stillOpen(id: string): Open | null {
    const entry = this.open.get(id);
    if (!entry) return null;
    if (this.now() < entry.question.expiresAt) return entry;
    this.settle(id, 'timeout');
    return null;
  }

  private closeThose(match: (question: Confirmation) => boolean): void {
    for (const question of this.list().filter(match)) this.settle(question.id, 'closed');
  }

  private settle(id: string, outcome: Outcome): boolean {
    const entry = this.open.get(id);
    if (!entry) return false;
    this.open.delete(id);
    entry.settle(outcome);
    this.tell();
    return true;
  }

  private tell(): void {
    this.deps.changed(this.list());
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}
