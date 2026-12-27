// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one that is no session asked the user: an app outside Axiboard, or the
// voice. Its call does not wait for the answer: the question stays open without
// it, what it is about is done on the user's yes even when nobody waits any
// more, and what became of it is kept for an hour.

import { randomUUID } from 'node:crypto';
import { FAILED, Refusal, refuse } from '../session-control-messages';
import type { Confirmations, Outcome, Question } from './confirmations';

const KEPT_MS = 60 * 60 * 1000;

const NOT_DONE: Record<Exclude<Outcome, 'yes'>, RequestState> = {
  no: { status: 'refused', message: 'The user said no, so nothing was done.' },
  timeout: { status: 'expired', message: 'The user did not answer in time, so nothing was done.' },
  cancelled: { status: 'expired', message: 'The question was closed without an answer, so nothing was done.' },
  closed: { status: 'expired', message: 'The question was closed without an answer, so nothing was done.' },
};

export type RequestState = { status: 'waiting' | 'refused' | 'expired' | 'failed'; message: string } | { status: 'done'; result: unknown };
export type KnownRequest = RequestState & { requestId: string };

/** Who asks, as a question names it: `sessionId` is no session's, and is what its requests are kept under. */
export type Asker = Pick<Question, 'sessionId' | 'from'> & { client: string };
/** What is asked. With `projectId`, that project's Overview shows the question too. */
export type Asking = Pick<Question, 'projectId' | 'tool' | 'title' | 'details' | 'answers' | 'where'>;

interface Request {
  id: string;
  asker: string;
  state: RequestState;
  /** When it was over; null while it goes on. */
  endedAt: number | null;
  /** Over when the state is the last one. Never rejects. */
  over: Promise<void>;
}

export interface OpenRequestsDeps {
  confirmations: () => Pick<Confirmations, 'request' | 'sessionClosed'>;
  log: { error(...args: unknown[]): void };
  now?: () => number;
}

export interface OpenRequestsWords {
  /** Whose requests they are, in the log. */
  who: string;
  /** What to do while the user has not answered. */
  goOn: string;
  /** How long a question waits; left out, as long as a session's. */
  timeoutMs?: number;
}

/** Over after this long, when `signal` is aborted, or when `done` is. */
function atMost(done: Promise<void>, seconds: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const end = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      resolve();
    };
    const timer = setTimeout(end, seconds * 1000);
    signal?.addEventListener('abort', end, { once: true });
    if (signal?.aborted) end();
    void done.then(end);
  });
}

export class OpenRequests {
  private readonly deps: OpenRequestsDeps;
  private readonly words: OpenRequestsWords;
  private readonly requests = new Map<string, Request>();

  constructor(deps: OpenRequestsDeps, words: OpenRequestsWords) {
    this.deps = deps;
    this.words = words;
  }

  /** Asks the user, and does `act` on their yes. Returns the request's id. */
  ask(asker: Asker, asking: Asking, act: () => Promise<unknown>): string {
    this.forgetOld();
    const { timeoutMs, goOn } = this.words;
    const asked = this.deps.confirmations().request({ ...asker, ...asking }, timeoutMs === undefined ? {} : { timeoutMs });
    if (!asked) refuse(`A question of yours already waits for the user${this.openOf(asker.sessionId)}. ${goOn}`);
    const waiting: RequestState = { status: 'waiting', message: `The user has not answered yet: the question is open in Axiboard. ${goOn}` };
    const request: Request = { id: randomUUID(), asker: asker.sessionId, state: waiting, endedAt: null, over: Promise.resolve() };
    request.over = asked.answer
      .then((outcome) => (outcome === 'yes' ? this.done(asking.tool, act) : NOT_DONE[outcome]))
      .then((state) => {
        request.state = state;
        request.endedAt = this.now();
      });
    this.requests.set(request.id, request);
    return request.id;
  }

  /** What became of a request, after a wait for it; with no seconds, what is known now. */
  async stateOf(asker: string, requestId: string, { seconds, signal }: { seconds: number; signal: AbortSignal | undefined }): Promise<KnownRequest> {
    this.forgetOld();
    const request = this.requests.get(requestId);
    if (request?.asker !== asker) refuse('There is no request with this id: it is over since more than an hour, or Axiboard was restarted.');
    if (request.endedAt === null && seconds > 0) await atMost(request.over, seconds, signal);
    return { requestId, ...request.state };
  }

  /** Who asked is gone: its open question is a no, and what it asked is forgotten. */
  forget(asker: string): void {
    this.deps.confirmations().sessionClosed(asker);
    for (const [id, request] of this.requests) if (request.asker === asker) this.requests.delete(id);
  }

  private async done(tool: string, act: () => Promise<unknown>): Promise<RequestState> {
    try {
      return { status: 'done', result: await act() };
    } catch (err) {
      if (err instanceof Refusal) return { status: 'failed', message: err.message };
      this.deps.log.error(`[${this.words.who}] could not do what the user said yes to:`, tool, err);
      return { status: 'failed', message: FAILED };
    }
  }

  /** The id of the request that waits, in words; '' when the question is not of this list. */
  private openOf(asker: string): string {
    const open = [...this.requests.values()].find((request) => request.asker === asker && request.endedAt === null);
    return open ? ` ("requestId": "${open.id}")` : '';
  }

  private forgetOld(): void {
    const before = this.now() - KEPT_MS;
    for (const [id, { endedAt }] of this.requests) if (endedAt !== null && endedAt < before) this.requests.delete(id);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}
