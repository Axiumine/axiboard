// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an app outside Axiboard asked the user. Its calls last a minute at most,
// and the user may take longer: so the question stays open without the call,
// what it is about is done on their yes even when nobody waits any more, and
// what became of it is kept for an hour, for check_request.

import { randomUUID } from 'node:crypto';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { ExternalClient } from '../../common/external-apps';
import { quoted } from '../manage/confirm-text';
import type { Confirmations, Outcome } from '../manage/confirmations';
import { FAILED, Refusal, refuse } from '../session-control-messages';
import { clientIdOf } from './client-id';

const KEPT_MS = 60 * 60 * 1000;

const NOT_DONE: Record<Exclude<Outcome, 'yes'>, RequestState> = {
  no: { status: 'refused', message: 'The user said no, so nothing was done.' },
  timeout: { status: 'expired', message: 'The user did not answer in time, so nothing was done.' },
  cancelled: { status: 'expired', message: 'The question was closed without an answer, so nothing was done.' },
  closed: { status: 'expired', message: 'The question was closed without an answer, so nothing was done.' },
};

export type RequestState = { status: 'waiting' | 'refused' | 'expired' | 'failed'; message: string } | { status: 'done'; result: unknown };

export interface Asking {
  /** The project it is about: its Overview shows the question too. */
  projectId?: string;
  tool: string;
  title: string;
  details: ConfirmationDetail[];
}

interface Request {
  id: string;
  clientId: string;
  state: RequestState;
  /** When it was over; null while it goes on. */
  endedAt: number | null;
  /** Over when the state is the last one. Never rejects. */
  over: Promise<void>;
}

export interface ClientRequestsDeps {
  confirmations: () => Pick<Confirmations, 'request' | 'sessionClosed'>;
  log: { error(...args: unknown[]): void };
  now?: () => number;
}

const WAITING: RequestState = { status: 'waiting', message: 'The user has not answered yet: the question is open in Axiboard. Go on with check_request.' };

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

export class ClientRequests {
  private readonly deps: ClientRequestsDeps;
  private readonly requests = new Map<string, Request>();

  constructor(deps: ClientRequestsDeps) {
    this.deps = deps;
  }

  /** Asks the user, and does `act` on their yes. Returns the request's id. */
  ask(client: ExternalClient, asking: Asking, act: () => Promise<unknown>): string {
    this.forgetOld();
    const asked = this.deps.confirmations().request({ sessionId: clientIdOf(client.id), from: quoted(client.name), client: client.name, ...asking });
    if (!asked) refuse(`A question of yours already waits for the user${this.openOf(client.id)}. Go on with check_request.`);
    const request: Request = { id: randomUUID(), clientId: client.id, state: WAITING, endedAt: null, over: Promise.resolve() };
    request.over = asked.answer.then(outcome => (outcome === 'yes' ? this.done(asking.tool, act) : NOT_DONE[outcome])).then((state) => {
      request.state = state;
      request.endedAt = this.now();
    });
    this.requests.set(request.id, request);
    return request.id;
  }

  /** What became of a request, after a wait for it. */
  async stateOf(clientId: string, requestId: string, { seconds, signal }: { seconds: number; signal: AbortSignal | undefined }): Promise<RequestState & { requestId: string }> {
    this.forgetOld();
    const request = this.requests.get(requestId);
    if (request?.clientId !== clientId) refuse('There is no request with this id: it is over since more than an hour, or Axiboard was restarted.');
    if (request.endedAt === null) await atMost(request.over, seconds, signal);
    return { requestId, ...request.state };
  }

  /** The app was removed, or has a new token: its open question is a no, and what it asked is forgotten. */
  forget(clientId: string): void {
    this.deps.confirmations().sessionClosed(clientIdOf(clientId));
    for (const [id, request] of this.requests) if (request.clientId === clientId) this.requests.delete(id);
  }

  private async done(tool: string, act: () => Promise<unknown>): Promise<RequestState> {
    try {
      return { status: 'done', result: await act() };
    } catch (err) {
      if (err instanceof Refusal) return { status: 'failed', message: err.message };
      this.deps.log.error('[external] could not do what the user said yes to:', tool, err);
      return { status: 'failed', message: FAILED };
    }
  }

  /** The id of the request that waits, in words; '' when the question is not of this list. */
  private openOf(clientId: string): string {
    const open = [...this.requests.values()].find(request => request.clientId === clientId && request.endedAt === null);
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
