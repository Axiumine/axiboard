// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asks the search worker (workers/search-messages.ts) for the sessions whose first or last messages hold a text, and for
// those that hold one with Match case, Match whole word or a regular expression. Each of the two has one worker, started
// at the first search and kept; one that fails fails the searches that wait, and the next starts another.

import { Worker } from 'node:worker_threads';
import type { TextSearch } from '../../shared/src/list-search';
import { worker } from './app-paths';
import type { MessageWindowOptions } from './message-windows';

interface Waiting {
  resolve(ids: unknown): void;
  reject(err: Error): void;
}

interface MessageSearch {
  search(query: string, options: MessageWindowOptions): Promise<unknown>;
  /**
   * find-sessions (session-find.ts). One at a time: a window's own search that still waits for its turn when the window
   * asks another (`windowId`) fails at once, as nobody reads its answer.
   */
  find(query: string, options: TextSearch, windowId?: number): Promise<unknown>;
}

/** A regular expression can take for ever on a text: past this its worker is ended. */
const FIND_LIMIT_MS = 10_000;

/** One worker, and the questions that wait for it. `dbPath` is asked for when it starts. */
function createAsker(dbPath: () => string) {
  let running: Worker | null = null;
  let lastId = 0;
  const waiting = new Map<number, Waiting>();

  function ended(failed: Worker, reason: Error): void {
    if (running !== failed) return;
    running = null;
    for (const wait of waiting.values()) wait.reject(reason);
    waiting.clear();
  }

  function start(): Worker {
    const created = new Worker(worker('search-messages'), { workerData: { dbPath: dbPath() } });
    created.on('message', ({ id, result, error }: { id: number; result?: unknown; error?: string }) => {
      const wait = waiting.get(id);
      waiting.delete(id);
      // With nothing left to search, the worker does not keep the app running.
      if (!waiting.size) created.unref();
      if (error === undefined) wait?.resolve(result);
      else wait?.reject(new Error(error));
    });
    created.on('error', (err: Error) => ended(created, err));
    created.on('exit', (code: number) => ended(created, new Error(`The message search stopped (${code})`)));
    return created;
  }

  return {
    ask(question: object): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const target = (running ??= start());
        const id = ++lastId;
        waiting.set(id, { resolve, reject });
        target.ref();
        target.postMessage({ id, ...question });
      });
    },
    /** Ends the worker, with `reason` for what waits. */
    end(reason: string): void {
      const target = running;
      if (!target) return;
      ended(target, new Error(reason));
      void target.terminate();
    },
  };
}

function createMessageSearch(dbPath: () => string): MessageSearch {
  const windows = createAsker(dbPath);
  const finder = createAsker(dbPath);
  let turn: Promise<unknown> = Promise.resolve();
  const latest = new Map<number, symbol>();

  async function findNow(query: string, options: TextSearch): Promise<unknown> {
    const limit = setTimeout(() => finder.end('The search took too long'), FIND_LIMIT_MS);
    try {
      return await finder.ask({ find: { query, options } });
    } finally {
      clearTimeout(limit);
    }
  }

  return {
    search: (query, options) => windows.ask({ query, options }),
    find(query, options, windowId) {
      const mine = Symbol(query);
      if (windowId !== undefined) latest.set(windowId, mine);
      const answer = turn.then(() => {
        if (windowId !== undefined && latest.get(windowId) !== mine) throw new Error('A newer search replaced this one');
        return findNow(query, options);
      });
      turn = answer.catch(() => undefined);
      return answer;
    },
  };
}

export { createMessageSearch };
export type { MessageSearch };
