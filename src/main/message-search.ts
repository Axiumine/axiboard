// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asks the search worker (workers/search-messages.ts) for the sessions whose first or last messages hold a text. One
// worker, started at the first search and kept; one that fails fails the searches that wait, and the next starts another.

import { Worker } from 'node:worker_threads';
import { worker } from './app-paths';
import type { MessageWindowOptions } from './message-windows';

interface Waiting {
  resolve(ids: unknown): void;
  reject(err: Error): void;
}

interface MessageSearch {
  search(query: string, options: MessageWindowOptions): Promise<unknown>;
}

/** `dbPath` is asked for when the worker starts. */
function createMessageSearch(dbPath: () => string): MessageSearch {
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
    search(query, options) {
      return new Promise((resolve, reject) => {
        const target = (running ??= start());
        const id = ++lastId;
        waiting.set(id, { resolve, reject });
        target.ref();
        target.postMessage({ id, query, options });
      });
    },
  };
}

export { createMessageSearch };
export type { MessageSearch };
