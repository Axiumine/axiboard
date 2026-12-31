// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sessions changed which files, from the activity index: who changed a file, which agent has worked on the files
// of a session, and two running sessions on one file. A change made by a shell command is not in it.
import path from 'node:path';
import type Database from 'better-sqlite3';

/** The tools that write a file, under the names the extractors give them. */
const WRITERS = "tool IN ('Edit', 'MultiEdit', 'Write', 'NotebookEdit') AND state <> 'error'";
/** A worktree inside or beside its repository: its files are the repository's. */
const WORKTREE = /(?:\.worktrees|\/\.worktrees|\/\.claude\/worktrees)\/[^/]+/;

export interface Write {
  sessionId: string;
  /** The absolute path. */
  file: string;
  edits: number;
  at: string;
}

interface Row {
  sessionId: string;
  target: string;
  cwd: string | null;
  edits: number;
  at: string;
}

const SELECT = 'SELECT a.sessionId, a.target, s.projectPath AS cwd, COUNT(*) AS edits, MAX(a.at) AS at FROM activity_actions a LEFT JOIN activity_sessions s USING (sessionId)';

function writeOf({ sessionId, target, cwd, edits, at }: Row, folder: string | null = null): Write[] {
  const from = cwd ?? folder;
  if (!target || (!path.isAbsolute(target) && !from)) return [];
  return [{ sessionId, file: path.resolve(from ?? '/', target), edits, at }];
}

/** The path a file has in its repository's own checkout, whichever worktree it was written in. */
export const inCheckout = (file: string): string => file.replaceAll('\\', '/').replace(WORKTREE, '');

/** What some sessions wrote, from a time on; `folder` is where a relative path is from when the index says none. */
export function writesOf(db: Database.Database, sessionIds: readonly string[], since = '', folder: string | null = null): Write[] {
  const query = db.prepare<[string, string], Row>(`${SELECT} WHERE a.sessionId IN (SELECT value FROM json_each(?)) AND a.at >= ? AND ${WRITERS} GROUP BY a.sessionId, a.target`);
  return query.all(JSON.stringify(sessionIds), since).flatMap((row) => writeOf(row, folder));
}

/** Every write of one file, by any session, in any worktree of its repository. */
export function writesTo(db: Database.Database, file: string): Write[] {
  const name = path.basename(file);
  const escaped = name.replace(/[\\%_]/g, (char) => ['\\', char].join(''));
  const suffix = `%/${escaped}`;
  const query = db.prepare<[string, string], Row>(`${SELECT} WHERE ${WRITERS} AND (a.target = ? OR replace(a.target, '\\', '/') LIKE ? ESCAPE '\\') GROUP BY a.sessionId, a.target`);
  const wanted = inCheckout(file);
  return query
    .all(name, suffix)
    .flatMap((row) => writeOf(row))
    .filter((write) => inCheckout(write.file) === wanted);
}

/** For each agent, how many of its sessions changed a file that `sessionId` changed. */
export function agentExperience(db: Database.Database, sessionId: string): Record<string, number> {
  const files = new Set(writesOf(db, [sessionId]).map((write) => inCheckout(write.file)));
  if (!files.size) return {};
  const links = db.prepare<[string], { sessionId: string; profileId: string }>('SELECT sessionId, profileId FROM agent_profile_sessions WHERE sessionId <> ?').all(sessionId);
  const agentOf = new Map(links.map((link) => [link.sessionId, link.profileId]));
  const touching = new Set(writesOf(db, [...agentOf.keys()]).flatMap((write) => (files.has(inCheckout(write.file)) ? [write.sessionId] : [])));
  const counts: Record<string, number> = {};
  for (const { profileId } of links.filter((link) => touching.has(link.sessionId))) counts[profileId] = (counts[profileId] ?? 0) + 1;
  return counts;
}
