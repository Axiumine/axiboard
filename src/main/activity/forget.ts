// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Deleting much of the activity at once. A project that is deleted leaves the
// ids of its sessions in activity_gone, in the transaction that deletes the
// project; the indexing worker then deletes what they did, some rows at a time,
// so that no other write waits long. What an app that quit did not finish is
// there at the next start.
import type Database from 'better-sqlite3';

/** How many rows one transaction deletes. */
const ROWS = 5000;

type Rest = () => Promise<unknown>;

/** What is left of a deleted project: its sessions are given up, and what it had chosen is deleted. */
export function giveUpProject(db: Database.Database, projectId: string, sessionIds: Iterable<string>): void {
  const giveUp = db.prepare<[string]>('INSERT OR IGNORE INTO activity_gone (sessionId) VALUES (?)');
  for (const id of sessionIds) giveUp.run(id);
  for (const table of ['activity_off', 'activity_reviews']) db.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`).run(projectId);
}

/** Whether there are sessions whose activity is still to be deleted. */
export function hasGone(db: Database.Database): boolean {
  return db.prepare('SELECT 1 FROM activity_gone LIMIT 1').get() !== undefined;
}

/** Deletes the actions of a session, some at a time. */
async function deleteActions(db: Database.Database, sessionId: string, rest: Rest): Promise<void> {
  const some = db.prepare<[string, number]>('DELETE FROM activity_actions WHERE id IN (SELECT id FROM activity_actions WHERE sessionId = ? LIMIT ?)');
  while (some.run(sessionId, ROWS).changes === ROWS) await rest();
}

/** Deletes all there is of the sessions that were given up. */
export async function forgetGone(db: Database.Database, rest: Rest): Promise<void> {
  const next = db.prepare<[], { sessionId: string }>('SELECT sessionId FROM activity_gone LIMIT 1');
  const others = ['activity_usage', 'activity_files', 'activity_sessions', 'activity_gone'].map(table => db.prepare<[string]>(`DELETE FROM ${table} WHERE sessionId = ?`));
  // The cursors go with the last actions: a transcript with none is read again from its start, if a project takes its session back.
  const finish = db.transaction((sessionId: string) => { for (const table of others) table.run(sessionId); });
  for (let gone = next.get(); gone; gone = next.get()) {
    await deleteActions(db, gone.sessionId, rest);
    finish(gone.sessionId);
    await rest();
  }
}
