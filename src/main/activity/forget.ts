// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Deleting much of the activity at once. A project that is deleted leaves the
// ids of its sessions in activity_gone, in the transaction that deletes the
// project; the indexing worker then deletes what they did, some rows at a time,
// so that no other write waits long. What an app that quit did not finish is
// there at the next start. The past of a project that stays is deleted the same
// way, up to a day the user chose.
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import type { OldData } from '../../../shared/src/maintenance-types';
import { present } from '../../common/present';
import { SessionLater } from '../session-later';
import { SessionPullRequests } from '../session-pull-requests';
import { OPENCODE } from './sources';
import { dayOf } from './store';

/** How many rows one transaction deletes. */
const ROWS = 5000;

type Rest = () => Promise<unknown>;

/** What is left of a deleted project: its sessions are given up, and what it had chosen is deleted. */
export function giveUpProject(db: Database.Database, projectId: string, sessionIds: readonly string[]): void {
  const giveUp = db.prepare<[string]>('INSERT OR IGNORE INTO activity_gone (sessionId) VALUES (?)');
  const unlink = db.prepare<[string, string]>('DELETE FROM session_handoffs WHERE sessionId = ? OR fromSessionId = ?');
  for (const id of sessionIds) {
    giveUp.run(id);
    unlink.run(id, id);
  }
  new SessionPullRequests(db).forget(sessionIds);
  new SessionLater(db).forget(sessionIds);
  for (const table of ['activity_off', 'activity_reviews', 'activity_since', 'session_handoffs']) db.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`).run(projectId);
}

/** The sessions of a project that another one continues: each has a copy of its conversation (handoff/files.ts). */
export function handoffSources(db: Database.Database, projectId: string): string[] {
  const rows = db.prepare<[string], { fromSessionId: string }>('SELECT DISTINCT fromSessionId FROM session_handoffs WHERE projectId = ?').all(projectId);
  return rows.map(({ fromSessionId }) => fromSessionId);
}

/** Whether there are sessions whose activity is still to be deleted. */
export function hasGone(db: Database.Database): boolean {
  return db.prepare('SELECT 1 FROM activity_gone LIMIT 1').get() !== undefined;
}

/** Later than any action. */
const EVER = '9999';

/** Deletes the actions of a session from before a time, some at a time, with a rest after each. */
async function deleteActions(db: Database.Database, { sessionId, before = EVER }: { sessionId: string; before?: string }, rest: Rest): Promise<void> {
  const some = db.prepare<[string, string, number]>('DELETE FROM activity_actions WHERE id IN (SELECT id FROM activity_actions WHERE sessionId = ? AND at < ? LIMIT ?)');
  while (some.run(sessionId, before, ROWS).changes > 0) await rest();
}

/** Deletes all there is of the sessions that were given up. */
export async function forgetGone(db: Database.Database, rest: Rest): Promise<void> {
  const next = db.prepare<[], { sessionId: string }>('SELECT sessionId FROM activity_gone LIMIT 1');
  const others = ['activity_agents', 'activity_usage', 'activity_files', 'activity_sessions', 'activity_gone'].map((table) => db.prepare<[string]>(`DELETE FROM ${table} WHERE sessionId = ?`));
  // The cursors go with the last actions: a transcript with none is read again from its start, if a project takes its session back.
  const finish = db.transaction((sessionId: string) => {
    for (const table of others) table.run(sessionId);
  });
  for (let gone = next.get(); gone; gone = next.get()) {
    await deleteActions(db, gone, rest);
    finish(gone.sessionId);
  }
}

type Did = Pick<OldData, 'actions' | 'sessions'>;

/** What some sessions did before a time, and the reviews of their project. */
export function countBefore(db: Database.Database, { projectId, sessionIds, before }: { projectId: string; sessionIds: readonly string[]; before: string }): Did & Pick<OldData, 'reviews'> {
  const did = db
    .prepare<[string, string], Did>(
      `
    SELECT COUNT(*) AS actions, COUNT(DISTINCT sessionId) AS sessions FROM activity_actions
    WHERE sessionId IN (SELECT value FROM json_each(?)) AND at < ?`,
    )
    .get(JSON.stringify(sessionIds), before);
  const asked = db.prepare<[string, string], Pick<OldData, 'reviews'>>('SELECT COUNT(*) AS reviews FROM activity_reviews WHERE projectId = ? AND at < ?').get(projectId, before);
  const { actions, sessions } = present(did, 'count of the actions');
  return { actions, sessions, reviews: present(asked, 'count of the reviews').reviews };
}

/** From now on nothing of a project from before a time is kept: its reviews go now, and what its sessions did with forgetBefore. */
export function keepSince(db: Database.Database, projectId: string, since: string): void {
  db.prepare<[string, string]>('INSERT INTO activity_since (projectId, since) VALUES (?, ?) ON CONFLICT(projectId) DO UPDATE SET since = MAX(since, excluded.since)').run(projectId, since);
  db.prepare<[string, string]>('DELETE FROM activity_reviews WHERE projectId = ? AND at < ?').run(projectId, since);
}

/** Deletes what some sessions did and used before a time, the first moment of a day. */
export async function forgetBefore(db: Database.Database, { sessionIds, before }: { sessionIds: readonly string[]; before: string }, rest: Rest): Promise<void> {
  const usage = db.prepare<[string, string]>('DELETE FROM activity_usage WHERE sessionId = ? AND day < ?');
  const session = db.prepare<[string, string]>('DELETE FROM activity_sessions WHERE sessionId = ? AND endedAt < ?');
  const later = db.prepare<[string, string, string]>('UPDATE activity_sessions SET startedAt = ? WHERE sessionId = ? AND startedAt < ?');
  const files = db.prepare<[string], { id: number; path: string }>('SELECT id, path FROM activity_files WHERE sessionId = ?');
  const dropFile = db.prepare<[number]>('DELETE FROM activity_files WHERE id = ?');
  const day = dayOf(before);
  // A subagent goes with its last action.
  const agents = db.prepare<[string]>(`DELETE FROM activity_agents WHERE sessionId = ? AND NOT EXISTS (
    SELECT 1 FROM activity_actions a WHERE a.sessionId = activity_agents.sessionId AND a.agent = activity_agents.agent)`);
  const finish = db.transaction((sessionId: string) => {
    usage.run(sessionId, day);
    agents.run(sessionId);
    if (session.run(sessionId, before).changes === 0) {
      later.run(before, sessionId, before);
      return;
    }
    // Where a transcript was read up to is kept while it is there: it is not read again for nothing.
    for (const { id, path } of files.all(sessionId)) if (!path.startsWith(OPENCODE) && !fs.existsSync(path)) dropFile.run(id);
  });
  for (const sessionId of sessionIds) {
    await deleteActions(db, { sessionId, before }, rest);
    finish(sessionId);
  }
}
