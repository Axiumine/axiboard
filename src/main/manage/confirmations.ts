// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions Axiboard asks the user before a tool does what starts a
// command, leaves the computer or cannot be taken back. A window or a paired
// phone answers, and the first answer wins. Only a yes is a yes: no answer in
// time, a cancelled call, a closed session and the app that quits are a no.
// The words of a question are the main process's, never an agent's.

import { randomUUID } from 'node:crypto';
import type { Confirmation, ConfirmationDetail } from '../../common/ipc/confirmations-api';

/** How long a question waits: a tool call may not take much longer. */
export const ANSWER_MS = 570_000;

export type Outcome = 'yes' | 'no' | 'timeout' | 'cancelled' | 'closed';

export interface Question {
  sessionId: string;
  /** The name of the session that asks. */
  from: string;
  /** The name of the app outside Axiboard that asks, when it is not a session (external/). */
  client?: string;
  /** The project that app asks about: it has none of its own. */
  projectId?: string;
  tool: string;
  title: string;
  details: ConfirmationDetail[];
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
  settle: (outcome: Outcome) => void;
}

export class Confirmations {
  private readonly deps: ConfirmationsDeps;
  private readonly open = new Map<string, Open>();

  constructor(deps: ConfirmationsDeps) {
    this.deps = deps;
  }

  list(): Confirmation[] {
    return [...this.open.values()].map(entry => entry.question);
  }

  /** Asks the user; null when the session already has a question open. */
  request(question: Question, { timeoutMs = ANSWER_MS, signal }: { timeoutMs?: number; signal?: AbortSignal } = {}): Asked | null {
    if (this.list().some(other => other.sessionId === question.sessionId)) return null;
    const id = randomUUID();
    if (signal?.aborted) return { id, answer: Promise.resolve('cancelled') };
    const askedAt = (this.deps.now ?? Date.now)();
    const answer = new Promise<Outcome>((resolve) => {
      const cancelled = () => { this.settle(id, 'cancelled'); };
      const timer = setTimeout(() => { this.settle(id, 'timeout'); }, timeoutMs);
      signal?.addEventListener('abort', cancelled, { once: true });
      this.open.set(id, {
        question: { ...question, id, askedAt, expiresAt: askedAt + timeoutMs },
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

  /** The user's answer; false when the question is not open any more. */
  answer(id: string, yes: boolean): boolean {
    return this.settle(id, yes ? 'yes' : 'no');
  }

  sessionClosed(sessionId: string): void {
    this.closeThose(question => question.sessionId === sessionId);
  }

  closeAll(): void {
    this.closeThose(() => true);
  }

  /** A session changed its id: its question goes with it. */
  rekey(from: string, to: string): void {
    const found = [...this.open.values()].find(entry => entry.question.sessionId === from);
    if (!found) return;
    found.question = { ...found.question, sessionId: to };
    this.tell();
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
}
