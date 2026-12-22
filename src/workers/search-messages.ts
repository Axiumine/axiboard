// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Search in messages" with First or Last, off the main thread (message-search.ts): it reads the windows of many sessions,
// which would hold up every window and terminal. Its connection to the database is read-only; the main process writes.
import * as threads from 'worker_threads';
import Database from 'better-sqlite3';
import { searchMessageWindows, type MessageWindowDb, type MessageWindowOptions } from '../main/message-windows';
import { messageWindowDb } from '../main/message-window-db';
import { fieldsOf, messageOf } from '../common/unknown-values';

if (!threads.parentPort) throw new Error('search-messages must run in a worker thread');
const port = threads.parentPort;
// What message-search.ts started the thread with. Node declares it as anything.
const dbPath = String(fieldsOf(Reflect.get(threads, 'workerData')).dbPath);

let windows: MessageWindowDb | null = null;

/** Opened at the first search; a failure is told to that search, and the next one tries again. */
function database(): MessageWindowDb {
  windows ??= messageWindowDb(new Database(dbPath, { readonly: true, fileMustExist: true, timeout: 5000 }));
  return windows;
}

// One search at a time, answered in the order asked.
port.on('message', ({ id, query, options }: { id: number; query: string; options: MessageWindowOptions }) => {
  try {
    port.postMessage({ id, result: searchMessageWindows(query, options, database()) });
  } catch (err) {
    port.postMessage({ id, error: messageOf(err) });
  }
});
