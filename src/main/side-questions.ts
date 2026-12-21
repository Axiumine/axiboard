// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Side questions (/btw). Claude Code writes them in no transcript: only its
// prompt history keeps what was asked. The answer is there only when our hook
// saved it (side-answers.ts). The session reads add them to a session's
// entries, as entries of their own that an app which does not know them skips.

import fs from 'fs';
import { fieldsOf } from '../common/unknown-values';
import { readAnswers } from './side-answers';

export interface SideQuestionEntry {
  type: 'side-question';
  uuid: string;
  timestamp: string;
  question: string;
  answer?: string;
}

const ASKED = /^\/btw\s+(?=\S)/;

/** Add the side questions of a history file to `bySession`. A missing or unreadable file has none. */
function readInto(bySession: Map<string, SideQuestionEntry[]>, file: string): Map<string, SideQuestionEntry[]> {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return bySession; }
  for (const line of text.split('\n')) {
    // Most lines are other prompts: not worth parsing.
    if (!line.includes('/btw')) continue;
    try {
      const { display, sessionId, timestamp } = fieldsOf(JSON.parse(line));
      const at = Number(timestamp);
      if (typeof display !== 'string' || !ASKED.test(display) || typeof sessionId !== 'string' || !Number.isFinite(at)) continue;
      const asked = bySession.get(sessionId) || [];
      asked.push({ type: 'side-question', uuid: `btw:${at}`, timestamp: new Date(at).toISOString(), question: display.replace(ASKED, '').trim() });
      bySession.set(sessionId, asked);
    } catch {}
  }
  return bySession;
}

export interface SideQuestionReader {
  /** A session's side questions. */
  (sessionId: string): SideQuestionEntry[];
  /** Stop watching the file. */
  stop(): void;
}

/**
 * Reads the side questions of a history file (or of several, asked for at each
 * read: one for each Claude account), with the answers saved in
 * `answersFile` (asked for at each read: it moves with the projects folder),
 * and again only when one of them has changed. A side question changes no
 * transcript, so nothing else would read the session again: from the first
 * read on, both are watched and `onChange` is called when a question or an
 * answer is added.
 */
export function sideQuestionReader(file: string | (() => string[]), onChange?: () => void, interval = 2000, answersFile?: () => string): SideQuestionReader {
  let seen = '';
  let count = 0;
  let watched: string[] = [];
  let bySession = new Map<string, SideQuestionEntry[]>();
  const histories = () => (typeof file === 'function' ? file() : [file]);
  const sources = () => [...histories(), ...(answersFile ? [answersFile()] : [])];
  const stamp = (source: string) => {
    try {
      const stat = fs.statSync(source);
      return `${source}:${stat.mtimeMs}:${stat.size}`;
    } catch { return `${source}:none`; }
  };
  const refresh = () => {
    const now = sources().map(stamp).join('|');
    if (now === seen) return;
    seen = now;
    bySession = new Map();
    for (const history of histories()) readInto(bySession, history);
    for (const { sessionId, askedAt, answer } of answersFile ? readAnswers(answersFile()) : []) {
      const asked = bySession.get(sessionId)?.find((q) => q.timestamp === askedAt);
      if (asked) asked.answer = answer;
    }
  };
  const total = () => [...bySession.values()].reduce((sum, asked) => sum + asked.reduce((n, q) => n + (q.answer ? 2 : 1), 0), 0);
  const changed = () => {
    refresh();
    const now = total();
    const added = now > count;
    count = now;
    if (added) onChange?.();
  };
  const stop = () => {
    for (const source of watched) fs.unwatchFile(source, changed);
    watched = [];
  };
  const read = (sessionId: string) => {
    refresh();
    // Watched again when the answers file has moved.
    if (onChange && sources().join('|') !== watched.join('|')) {
      stop();
      watched = sources();
      count = total();
      for (const source of watched) fs.watchFile(source, { interval, persistent: false }, changed);
    }
    return bySession.get(sessionId) || [];
  };
  return Object.assign(read, { stop });
}
