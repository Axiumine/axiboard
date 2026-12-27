// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests in the transcripts that were in the lists before the app
// kept them (session-pull-requests.ts): read once, in the indexing worker. A
// transcript that is read from then on gives its own.
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import readline from 'node:readline';
import { fieldOf } from '../../common/unknown-values';
import { SessionPullRequests } from '../session-pull-requests';

function urlIn(line: string): string[] {
  // Few lines of a long file are links: the others are not parsed.
  if (!line.includes('"pr-link"')) return [];
  try {
    const entry: unknown = JSON.parse(line);
    const url = fieldOf(entry, 'type') === 'pr-link' ? fieldOf(entry, 'prUrl') : null;
    return typeof url === 'string' ? [url] : [];
  } catch {
    return []; // a line still being written
  }
}

async function urlsIn(file: string): Promise<string[]> {
  const urls = new Set<string>();
  try {
    for await (const line of readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
      for (const url of urlIn(line)) urls.add(url);
    }
  } catch {
    /* the transcript is gone, or cannot be read: what was found stays */
  }
  return [...urls];
}

/** Reads the transcripts of Claude Code in the lists, with a rest after each. */
export async function findPullRequests(db: Database.Database, rest: () => Promise<unknown>): Promise<void> {
  const links = new SessionPullRequests(db);
  const rows = db.prepare<[], { sessionId: string; sessionFile: string }>("SELECT sessionId, sessionFile FROM session_cache WHERE sessionFile IS NOT NULL AND COALESCE(runtime, 'claude') = 'claude'").all();
  for (const { sessionId, sessionFile } of rows) {
    links.note(sessionId, await urlsIn(sessionFile));
    await rest();
  }
}
