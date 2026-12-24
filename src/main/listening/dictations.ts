// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dictations of the app's pages: each brings its words to the page that
// opened it, which writes them where the user is, or to a session, where the
// main process puts them. Words a session cannot take go back to the page, for
// the user to copy: nothing that was said is lost without a word.
import type { DictationEvent, DictationRequest } from '../../common/ipc/listening-api';
import { putInSession } from './in-session';
import type { InSessionDeps } from './in-session';
import type { Listener } from './listener';

/** The page of a window, as far as this uses it. */
export interface DictationPage {
  isDestroyed(): boolean;
  send(channel: string, event: DictationEvent): void;
  once(event: 'destroyed', listener: () => void): unknown;
}

export interface DictationsDeps {
  listener: Pick<Listener, 'openDictation' | 'openTest'>;
  inSession: InSessionDeps;
}

export class Dictations {
  private readonly deps: DictationsDeps;
  private readonly open = new Map<number, { page: DictationPage; finish: () => void }>();
  private last = 0;

  constructor(deps: DictationsDeps) {
    this.deps = deps;
  }

  start(page: DictationPage, { sessionId, isTest = false }: DictationRequest): number {
    const { listener } = this.deps;
    const id = ++this.last;
    const tell = (event: DictationEvent): void => { if (!page.isDestroyed()) page.send('dictation-heard', event); };
    // A session takes its time: the sentences go in one after the other, and the end after them.
    let written = Promise.resolve();
    const handlers = {
      onText: (text: string): void => {
        if (sessionId === undefined) tell({ id, type: 'text', text });
        else written = written.then(() => this.put(sessionId, text, (why) => { tell({ id, type: 'kept', text, why }); }));
      },
      onEnd: (problem: string | null): void => {
        this.open.delete(id);
        void written.then(() => { tell({ id, type: 'end', problem }); });
      },
    };
    const finish = isTest ? listener.openTest(handlers) : listener.openDictation(handlers);
    this.open.set(id, { page, finish });
    page.once('destroyed', () => { this.finish(page, id); });
    return id;
  }

  /** No more audio. Only for the page that opened it. */
  finish(page: unknown, id: unknown): void {
    const dictation = typeof id === 'number' ? this.open.get(id) : undefined;
    if (dictation?.page === page) dictation?.finish();
  }

  private async put(sessionId: string, text: string, onRefused: (why: string) => void): Promise<void> {
    const done = await putInSession(this.deps.inSession, sessionId, text).catch(() => ({ ok: false as const, error: 'The session did not take it.' }));
    if (!done.ok) onRefused(done.error);
  }
}
