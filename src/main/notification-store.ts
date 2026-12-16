// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notifications in the database, until the user deletes them. One table:
// `box` is where a notification is (unread, read, archived). Who may move what
// is shared/src/notifications-model.ts; which are raised at all, and who hears
// of it, is user-notifications.ts.
//
// A session's own alerts (it needs you, it finished) share one unread line: a
// new one takes its place and counts. What an agent sends is a line each.

import type Database from 'better-sqlite3';
import type { NotificationBox, NotificationCounts, NotificationKind, NotificationPage, UserNotification } from '../../shared/src/notifications-model';
import { isAutomatic } from '../../shared/src/notifications-model';

/** How many notifications one page of a box has. */
export const PAGE_SIZE = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTOMATIC = "kind IN ('attention', 'finished')";

interface NotificationRow extends Omit<UserNotification, 'diffId'> {
  diffId: string | null;
}

/** A notification to add: raised `at`. */
export interface NewNotification {
  sessionId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  session: string;
  project: string | null;
  diffId?: string;
  at: number;
}

/** Where a page starts: after this notification, in the order of the list. */
export type PageStart = Pick<UserNotification, 'lastAt' | 'id'>;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sessionId TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    session TEXT NOT NULL,
    project TEXT,
    diffId TEXT,
    count INTEGER NOT NULL DEFAULT 1,
    box TEXT NOT NULL DEFAULT 'unread',
    createdAt INTEGER NOT NULL,
    lastAt INTEGER NOT NULL,
    movedAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_box ON notifications(box, lastAt, id);
  CREATE INDEX IF NOT EXISTS idx_notifications_session ON notifications(sessionId, box);
`;

const COLUMNS = 'id, sessionId, kind, title, body, session, project, diffId, count, box, createdAt, lastAt';

function notificationOf({ diffId, ...row }: NotificationRow): UserNotification {
  return diffId ? { ...row, diffId } : row;
}

function prepareAll(db: Database.Database) {
  return {
    get: db.prepare<[number], NotificationRow>(`SELECT ${COLUMNS} FROM notifications WHERE id = ?`),
    page: db.prepare<[NotificationBox, number, number, number], NotificationRow>(`
      SELECT ${COLUMNS} FROM notifications WHERE box = ? AND (lastAt, id) < (?, ?) ORDER BY lastAt DESC, id DESC LIMIT ?
    `),
    counts: db.prepare<[], { box: NotificationBox; n: number }>('SELECT box, COUNT(*) AS n FROM notifications GROUP BY box'),
    ownUnread: db.prepare<[string], { id: number }>(`
      SELECT id FROM notifications WHERE sessionId = ? AND box = 'unread' AND ${AUTOMATIC} ORDER BY lastAt DESC, id DESC LIMIT 1
    `),
    insert: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO notifications (sessionId, kind, title, body, session, project, diffId, createdAt, lastAt, movedAt)
      VALUES (@sessionId, @kind, @title, @body, @session, @project, @diffId, @at, @at, @at)
    `),
    raiseAgain: db.prepare<[Record<string, unknown>]>(`
      UPDATE notifications SET kind = @kind, title = @title, body = @body, session = @session, project = @project, diffId = @diffId,
        count = count + 1, lastAt = @at WHERE id = @id
    `),
    move: db.prepare<[NotificationBox, number, number, NotificationBox]>('UPDATE notifications SET box = ?, movedAt = ? WHERE id = ? AND box = ?'),
    moveAll: db.prepare<[NotificationBox, number, NotificationBox, number]>('UPDATE notifications SET box = ?, movedAt = ? WHERE box = ? AND lastAt <= ?'),
    remove: db.prepare<[number, NotificationBox]>('DELETE FROM notifications WHERE id = ? AND box = ?'),
    removeAll: db.prepare<[NotificationBox, number]>('DELETE FROM notifications WHERE box = ? AND lastAt <= ?'),
    readSession: db.prepare<[number, string]>(`UPDATE notifications SET box = 'read', movedAt = ? WHERE sessionId = ? AND box = 'unread' AND ${AUTOMATIC}`),
    unreadSessions: db.prepare<[], { sessionId: string }>(`SELECT DISTINCT sessionId FROM notifications WHERE box = 'unread' AND ${AUTOMATIC} ORDER BY sessionId`),
    unreadSent: db.prepare<[string], { id: number }>(`SELECT id FROM notifications WHERE sessionId = ? AND box = 'unread' AND NOT ${AUTOMATIC}`),
    rekey: db.prepare<[string, string]>('UPDATE notifications SET sessionId = ? WHERE sessionId = ?'),
    archiveOld: db.prepare<[number, number]>("UPDATE notifications SET box = 'archived', movedAt = ? WHERE box = 'read' AND movedAt <= ?"),
    deleteOld: db.prepare<[number]>("DELETE FROM notifications WHERE box = 'archived' AND movedAt <= ?"),
  };
}

/** The notifications of an open database, whose table it makes when it is not there. */
export class NotificationStore {
  readonly #db: Database.Database;
  readonly #stmts: ReturnType<typeof prepareAll>;

  constructor(db: Database.Database) {
    db.exec(SCHEMA);
    this.#db = db;
    this.#stmts = prepareAll(db);
  }

  get(id: number): UserNotification | null {
    const row = this.#stmts.get.get(id);
    return row ? notificationOf(row) : null;
  }

  counts(): NotificationCounts {
    const out: NotificationCounts = { unread: 0, read: 0, archived: 0 };
    for (const { box, n } of this.#stmts.counts.all()) out[box] = n;
    return out;
  }

  /** Newest first, from the start of the box or after `before`. */
  page(box: NotificationBox, before?: PageStart | null): NotificationPage {
    const rows = this.#stmts.page.all(box, before?.lastAt ?? Number.MAX_SAFE_INTEGER, before?.id ?? 0, PAGE_SIZE + 1);
    return { items: rows.slice(0, PAGE_SIZE).map(notificationOf), counts: this.counts(), more: rows.length > PAGE_SIZE };
  }

  /** Adds it, or raises again the unread line its session has for its own alerts. Returns the line's id. */
  add(notification: NewNotification): number {
    const row = { ...notification, diffId: notification.diffId ?? null };
    return this.#once(() => {
      const open = isAutomatic(notification.kind) ? this.#stmts.ownUnread.get(notification.sessionId) : undefined;
      if (!open) return Number(this.#stmts.insert.run(row).lastInsertRowid);
      this.#stmts.raiseAgain.run({ ...row, id: open.id });
      return open.id;
    });
  }

  /** How many of them moved: those that were in `from`. */
  move(ids: readonly number[], from: NotificationBox, to: NotificationBox, at: number): number {
    return this.#once(() => ids.reduce((moved, id) => moved + this.#stmts.move.run(to, at, id, from).changes, 0));
  }

  /** A whole box, but what was raised after `upTo`. */
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number, at: number): number {
    return this.#stmts.moveAll.run(to, at, from, upTo).changes;
  }

  remove(ids: readonly number[], box: NotificationBox): number {
    return this.#once(() => ids.reduce((removed, id) => removed + this.#stmts.remove.run(id, box).changes, 0));
  }

  removeAll(box: NotificationBox, upTo: number): number {
    return this.#stmts.removeAll.run(box, upTo).changes;
  }

  /** The session was looked at: its own alerts are read. What its agent sent is not. */
  readSession(sessionId: string, at: number): number {
    return this.#stmts.readSession.run(at, sessionId).changes;
  }

  /** The sessions with alerts of their own still unread. */
  unreadSessions(): string[] {
    return this.#stmts.unreadSessions.all().map(row => row.sessionId);
  }

  /** How many its agent sent that are still unread. */
  unreadSent(sessionId: string): number {
    return this.#stmts.unreadSent.all(sessionId).length;
  }

  rekey(from: string, to: string): void {
    this.#stmts.rekey.run(to, from);
  }

  /** Archives what was read, and deletes what was archived, that many days ago or more; 0 days is never. Returns how many it touched. */
  sweep({ archiveDays, deleteDays }: { archiveDays: number; deleteDays: number }, now: number): number {
    return this.#once(() => {
      const deleted = deleteDays > 0 ? this.#stmts.deleteOld.run(now - deleteDays * DAY_MS).changes : 0;
      const archived = archiveDays > 0 ? this.#stmts.archiveOld.run(now, now - archiveDays * DAY_MS).changes : 0;
      return deleted + archived;
    });
  }

  /** In one transaction. */
  #once<T>(change: () => T): T {
    return this.#db.transaction(change)();
  }
}
