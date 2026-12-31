// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed a file: the sessions of the activity index that wrote it, with their agent and their pull requests.
import type Database from 'better-sqlite3';
import type { FileSession } from '../../common/ipc/agents-checks-api';
import { writesTo, type Write } from './write-history';

const MOST_SESSIONS = 50;

export interface FileSessionsDeps {
  db: Database.Database;
  /** The title and the CLI of a session, and whether it is still there. */
  session: (sessionId: string) => { title: string; cli: string; isThere: boolean };
  agent: (sessionId: string) => { id: string; name: string } | null;
}

function summed(writes: readonly Write[]): Write[] {
  const bySession = new Map<string, Write>();
  for (const write of writes) {
    const known = bySession.get(write.sessionId);
    bySession.set(write.sessionId, known ? { ...known, edits: known.edits + write.edits, at: known.at > write.at ? known.at : write.at } : write);
  }
  return [...bySession.values()].sort((a, b) => b.at.localeCompare(a.at));
}

export function fileSessions({ db, session, agent }: FileSessionsDeps, file: string): FileSession[] {
  const links = db.prepare<[string], { url: string }>('SELECT url FROM session_pull_requests WHERE sessionId = ? AND isRemoved = 0 ORDER BY linkedAt');
  return summed(writesTo(db, file))
    .slice(0, MOST_SESSIONS)
    .map(({ sessionId, edits, at }) => {
      const { title, cli, isThere } = session(sessionId);
      return { sessionId, title, cli, agent: agent(sessionId), edits, at, pullRequests: links.all(sessionId).map(({ url }) => url), canAsk: isThere };
    });
}
