// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The note at the top of a session that is back from Later: the user's own line, the last sentence said, the files
// touched and the state of its pull requests. No model is asked.

import type Database from 'better-sqlite3';
import type { AgentResumeNote } from '../../../common/ipc/agents-review-api';
import { seenOf } from './report';
import type { QualityStore } from './store';

const FILES_SHOWN = 6;
const SENTENCE_MAX = 240;

export function lastSentenceOf(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  // A split gives one piece at least.
  const last = String(flat.split(/(?<=[.!?])\s+/).at(-1));
  return last.length > SENTENCE_MAX ? `…${last.slice(-SENTENCE_MAX)}` : last;
}

export interface ResumeDeps {
  store: QualityStore;
  db: Database.Database;
  lastAnswer: (sessionId: string) => Promise<string>;
}

export async function resumeNoteOf({ store, db, lastAnswer }: ResumeDeps, sessionId: unknown): Promise<AgentResumeNote | null> {
  if (typeof sessionId !== 'string') return null;
  const note = store.resumeNote(sessionId);
  if (note === null) return null;
  const { files, pullRequests } = seenOf(db, sessionId);
  return { note, lastSentence: lastSentenceOf(await lastAnswer(sessionId)), files: files.slice(0, FILES_SHOWN), pullRequests };
}
