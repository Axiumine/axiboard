// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent did recently in a project, a few lines of its context: its last sessions there, with their title, date,
// pull requests and the files they changed. Counted from what Axiboard keeps, with no model and within a limit. The
// titles are text others wrote: they are quoted, masked and cut.

import path from 'node:path';
import type Database from 'better-sqlite3';
import { WRITES } from '../activity/targets';
import { isInsidePath } from '../knowledge-folders';
import { maskSecrets, oneLine } from './knowledge-text';

const MOST_SESSIONS = 5;
const MOST_FILES = 5;
const MOST_PULLS = 3;
const TITLE_MAX = 80;
export const RECENT_BUDGET = 1500;

export interface RecentDeps {
  db: Database.Database;
  titleOf(sessionId: string): string;
  foldersOf(projectId: string): readonly string[];
}

/** The tables of the activity index and of the pull requests are not there until they are used. */
function rows<T>(db: Database.Database, sql: string, ...args: string[]): T[] {
  try {
    return db.prepare<string[], T>(sql).all(...args);
  } catch (err) {
    if (err instanceof Error && err.message.includes('no such table')) return [];
    throw err;
  }
}

/** A file as it is named from the folder of the project it is in, else by its name alone. */
function shortPath(file: string, folders: readonly string[]): string {
  const folder = folders.find((one) => isInsidePath(file, one));
  return oneLine(folder ? path.relative(folder, file) : path.basename(file));
}

function filesOf(db: Database.Database, sessionId: string, folders: readonly string[]): string {
  const tools = [...WRITES].map(() => '?').join(', ');
  const found = rows<{ target: string }>(db, `SELECT DISTINCT target FROM activity_actions WHERE sessionId = ? AND tool IN (${tools}) AND state <> 'error' AND target <> '' ORDER BY id DESC`, sessionId, ...WRITES);
  if (!found.length) return '';
  const shown = found.slice(0, MOST_FILES).map(({ target }) => shortPath(target, folders));
  const more = found.length > MOST_FILES ? ` and ${found.length - MOST_FILES} more` : '';
  return `; changed ${shown.join(', ')}${more}`;
}

/** How each pull request of the session ended, as far as it is known. */
function pullsOf(db: Database.Database, sessionId: string): string {
  const found = rows<{ url: string; state: string | null }>(db, 'SELECT l.url, s.state FROM session_pull_requests l LEFT JOIN session_pull_request_states s ON s.url = l.url WHERE l.sessionId = ? AND l.isRemoved = 0 ORDER BY l.linkedAt DESC', sessionId);
  return found
    .slice(0, MOST_PULLS)
    .map(({ url, state }) => {
      const outcome = state && state !== 'GONE' ? ` ${state.toLowerCase()}` : '';
      return `; PR #${url.slice(url.lastIndexOf('/') + 1)}${outcome}`;
    })
    .join('');
}

/** The lines of the last sessions of an agent in a project, the latest first, but the one that is starting. */
export function recentLines(deps: RecentDeps, profileId: string, projectId: string, sessionId: string): string[] {
  const { db } = deps;
  const sessions = rows<{ sessionId: string; startedAt: string }>(db, 'SELECT sessionId, startedAt FROM agent_profile_sessions WHERE profileId = ? AND projectId = ? AND sessionId <> ? ORDER BY startedAt DESC LIMIT 20', profileId, projectId, sessionId);
  const folders = sessions.length ? deps.foldersOf(projectId) : [];
  const lines: string[] = [];
  let size = 0;
  for (const session of sessions) {
    if (lines.length >= MOST_SESSIONS) break;
    const title = oneLine(maskSecrets(deps.titleOf(session.sessionId))).slice(0, TITLE_MAX);
    const did = `${filesOf(db, session.sessionId, folders)}${pullsOf(db, session.sessionId)}`;
    // A session that has no title and did nothing says nothing.
    if (!title && !did) continue;
    const line = `- ${session.startedAt.slice(0, 10)} ${JSON.stringify(title || 'Untitled')}${did}`;
    size += line.length;
    if (size > RECENT_BUDGET) break;
    lines.push(line);
  }
  return lines;
}
