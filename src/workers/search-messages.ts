// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Search in messages" with First or Last, and find-sessions, off the main thread (message-search.ts): they read many
// conversations, which would hold up every window and terminal. Its connection to the database is read-only; the main process writes.
import * as threads from 'worker_threads';
import Database from 'better-sqlite3';
import { searchMessageWindows, type MessageWindowDb, type MessageWindowOptions } from '../main/message-windows';
import { messageWindowDb } from '../main/message-window-db';
import { findSessions, sessionTexts, type SessionTexts } from '../main/session-find';
import type { TextSearch } from '../../shared/src/list-search';
import { fieldsOf, messageOf } from '../common/unknown-values';

if (!threads.parentPort) throw new Error('search-messages must run in a worker thread');
const port = threads.parentPort;
// What message-search.ts started the thread with. Node declares it as anything.
const dbPath = String(fieldsOf(Reflect.get(threads, 'workerData')).dbPath);

interface Question {
  id: number;
  query: string;
  options: MessageWindowOptions;
  find?: { query: string; options: TextSearch };
}

let opened: { windows: MessageWindowDb; texts: SessionTexts } | null = null;

/** Opened at the first search; a failure is told to that search, and the next one tries again. */
function database(): { windows: MessageWindowDb; texts: SessionTexts } {
  if (!opened) {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true, timeout: 5000 });
    opened = { windows: messageWindowDb(db), texts: sessionTexts(db) };
  }
  return opened;
}

const answer = ({ query, options, find }: Question): unknown => (find ? findSessions(find.query, find.options, database().texts) : searchMessageWindows(query, options, database().windows));

// One search at a time, answered in the order asked.
port.on('message', (question: Question) => {
  const { id } = question;
  try {
    port.postMessage({ id, result: answer(question) });
  } catch (err) {
    port.postMessage({ id, error: messageOf(err) });
  }
});
