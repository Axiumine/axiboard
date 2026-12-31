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

/** What a page says when what was in it is gone: it closed, it fell, or another one is in its place, itself read again too. */
type PageGone = 'destroyed' | 'render-process-gone' | 'did-navigate';
const PAGE_GONE: readonly PageGone[] = ['destroyed', 'render-process-gone', 'did-navigate'];

/** The page of a window, as far as this uses it. */
export interface DictationPage {
  send(channel: string, value: unknown): void;
  on(event: PageGone, listener: () => void): unknown;
  removeListener(event: PageGone, listener: () => void): unknown;
}

export interface DictationsDeps {
  listener: Pick<Listener, 'openDictation' | 'openTest'>;
  inSession: InSessionDeps;
}

export class Dictations {
  private readonly deps: DictationsDeps;
  /** `tell`: to its page, as long as that is there. */
  private readonly open = new Map<number, { page: DictationPage; isTest: boolean; finish: () => void; tell: (channel: string, value: unknown) => void }>();
  private last = 0;

  constructor(deps: DictationsDeps) {
    this.deps = deps;
  }

  start(page: DictationPage, { sessionId, isTest = false, isUntilStop = false }: DictationRequest): number {
    const { listener } = this.deps;
    const id = ++this.last;
    let isGone = false;
    const toPage = (channel: string, value: unknown): void => {
      if (!isGone) page.send(channel, value);
    };
    const tell = (event: DictationEvent): void => {
      toPage('dictation-heard', event);
    };
    const leave = (): void => {
      isGone = true;
      this.finish(page, id);
    };
    // The microphone is for whoever opened it: with their page gone it would go on writing in the session.
    for (const gone of PAGE_GONE) page.on(gone, leave);
    let cutBy: string | null = null;
    // A session takes its time: the sentences go in one after the other, and the end after them.
    let written = Promise.resolve();
    const handlers = {
      onCut: (why: string): void => {
        if (isTest) return; // Its page shows the words, and why, by itself.
        cutBy = why;
        tell({ id, type: 'kept', text: '', why });
      },
      onText: (text: string): void => {
        if (cutBy !== null) tell({ id, type: 'kept', text, why: cutBy });
        else if (sessionId === undefined) tell({ id, type: 'text', text });
        else
          written = written.then(() =>
            this.put(sessionId, text, (why) => {
              tell({ id, type: 'kept', text, why });
            }),
          );
      },
      onEnd: (problem: string | null): void => {
        this.open.delete(id);
        void written.then(() => {
          tell({ id, type: 'end', problem });
          for (const gone of PAGE_GONE) page.removeListener(gone, leave);
        });
      },
    };
    const finish = isTest ? listener.openTest(handlers) : listener.openDictation(handlers, isUntilStop);
    this.open.set(id, { page, isTest, finish, tell: toPage });
    return id;
  }

  /** No more audio. Only for the page that opened it. */
  finish(page: unknown, id: unknown): void {
    const dictation = typeof id === 'number' ? this.open.get(id) : undefined;
    if (dictation?.page === page) dictation?.finish();
  }

  /** To the pages that try the microphone. */
  tellTries(channel: string, value: unknown): void {
    for (const { isTest, tell } of this.open.values()) if (isTest) tell(channel, value);
  }

  private async put(sessionId: string, text: string, onRefused: (why: string) => void): Promise<void> {
    const done = await putInSession(this.deps.inSession, sessionId, text).catch(() => ({ ok: false as const, error: 'The session did not take it.' }));
    if (!done.ok) onRefused(done.error);
  }
}
