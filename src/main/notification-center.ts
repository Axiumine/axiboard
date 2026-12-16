// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center: every notification the user got, kept in the
// database until they delete it.
//
// The sessions' own alerts (it needs you, it finished) come from
// session-alerts.ts and share one unread line for each session: a new one takes
// its place and counts. Agents send theirs through notify_user and send_message
// (session-control.ts), a line each. The windows and the phones
// (remote-notifications.ts) read pages of it and change it here, and hear
// 'notifications-changed' with how many each box has. Which moves a box allows
// is shared/src/notifications-model.ts. What is read here is taken back from the
// system's notifications and from the phones.

import type Database from 'better-sqlite3';
import type { NotificationBox, NotificationChange, NotificationCounts, NotificationPage, UserNotification } from '../../shared/src/notifications-model';
import { BOXES, actionsFor, isAutomatic, isBox, mayMove } from '../../shared/src/notifications-model';
import type { IpcMainLike } from './ipc/handler-types';
import type { NewNotification, NotificationCenterDeps, NotificationCenterLike, NotificationStoreLike, PageStart, SentNotification } from './notification-center-types';
import type { SaidAlert } from './session-alerts';

/** How many notifications one page of a box has. */
const PAGE_SIZE = 200;
/** How many notifications of one session's agent may wait to be read: one that goes round in circles stops there. */
const MAX_UNREAD_SENT = 20;

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTOMATIC = "kind IN ('attention', 'finished')";
const TURNED_OFF = 'The user has turned off notifications from agents in Axiboard\'s settings.';
const TOO_MANY = `The user has ${MAX_UNREAD_SENT} notifications of yours to read. Send no more until they have read some.`;
const WRONG = { error: 'Wrong notification.' };

interface NotificationRow extends Omit<UserNotification, 'diffId'> {
  diffId: string | null;
}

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
class NotificationStore implements NotificationStoreLike {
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

const keyOf = (id: number): string => `notification:${id}`;

/** What may be done with them, and who hears of it. */
class NotificationCenter implements NotificationCenterLike {
  readonly #deps: NotificationCenterDeps;
  readonly #now: () => number;
  /** What agents sent that the system may still show: notification ids. */
  readonly #popped = new Set<number>();

  constructor(deps: NotificationCenterDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** An alert of a session's own, as it was said. */
  record({ sessionId, kind, title, body, diffId, at }: SaidAlert): void {
    const { store, about } = this.#deps;
    store.add({ sessionId, kind, title, body, session: title, project: about(sessionId).project, at, ...(diffId ? { diffId } : {}) });
    this.#tell();
  }

  /** An agent's notification: { id }, or the sentence that tells it why not. */
  send(sessionId: string, { kind, title, body }: SentNotification): { id: number } | { error: string } {
    const { store, settings, about, isSeen } = this.#deps;
    if (!settings().notifyAgents) return { error: TURNED_OFF };
    if (store.unreadSent(sessionId) >= MAX_UNREAD_SENT) return { error: TOO_MANY };
    const at = this.#now();
    const { session: name, project } = about(sessionId);
    const session = name || 'A session';
    const id = store.add({ sessionId, kind, title, body, session, project, at });
    this.#tell();
    if (!isSeen(sessionId)) this.#popUp(id, { sessionId, title, body: body || session, at });
    return { id };
  }

  /** One clicked: read, with its session in front; `opened` is false when there is none any more. */
  open(id: number): { opened: boolean } {
    const item = this.#deps.store.get(id);
    if (!item) return { opened: false };
    if (item.box === 'unread') this.move([id], 'read');
    return { opened: this.#deps.openSession(item.sessionId) };
  }

  page(box: NotificationBox, before?: PageStart | null): NotificationPage {
    return this.#deps.store.page(box, before);
  }

  /** Moves each to a box, where its own has a button for it; the others stay. */
  move(ids: readonly number[], to: NotificationBox): NotificationChange {
    const from = BOXES.map(box => box.key).filter(box => mayMove(box, to));
    return this.#changed(from.reduce((moved, box) => moved + this.#deps.store.move(ids, box, to, this.#now()), 0));
  }

  /** A whole box, but what was raised after `upTo`: the user had not seen it. */
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number): NotificationChange {
    if (!actionsFor(from).all.some(action => action.to === to)) return { error: `The ${from} notifications cannot all go there.` };
    return this.#changed(this.#deps.store.moveAll(from, to, upTo, this.#now()));
  }

  /** Only archived ones are deleted one by one. */
  remove(ids: readonly number[]): NotificationChange {
    return this.#changed(this.#deps.store.remove(ids, 'archived'));
  }

  removeAll(box: NotificationBox, upTo: number): NotificationChange {
    return this.#changed(this.#deps.store.removeAll(box, upTo));
  }

  /** The session was opened: its own alerts are read. */
  seen(sessionId: string): void {
    this.#changed(this.#deps.store.readSession(sessionId, this.#now()));
  }

  unreadSessions(): string[] {
    return this.#deps.store.unreadSessions();
  }

  /** What is older than the days chosen in Settings goes. */
  sweep(): void {
    const { notificationsArchiveDays: archiveDays, notificationsDeleteDays: deleteDays } = this.#deps.settings();
    this.#changed(this.#deps.store.sweep({ archiveDays, deleteDays }, this.#now()));
  }

  /** A broadcast.ts event: a session keeps its notifications when its id changes. */
  hear(channel: string, args: unknown[]): void {
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    const [from, to] = args;
    if (typeof from === 'string' && typeof to === 'string' && to && from !== to) this.#deps.store.rekey(from, to);
  }

  /** The computer's notification and the phones'. */
  #popUp(id: number, { at, ...words }: { sessionId: string; title: string; body: string; at: number }): void {
    this.#popped.add(id);
    this.#deps.show({ ...words, key: keyOf(id) }, () => { this.open(id); });
    // A phone from before the notification centre knows this event, and this kind.
    this.#deps.emit('session-alert', { ...words, kind: 'attention', at, notificationId: id });
  }

  /** Every window and phone hears how many there are. */
  #tell(): NotificationCounts {
    const counts = this.#deps.store.counts();
    this.#deps.emit('notifications-changed', counts);
    return counts;
  }

  /** After a change of `touched` notifications: the counts, which everyone hears when any did. */
  #changed(touched: number): { counts: NotificationCounts } {
    if (touched === 0) return { counts: this.#deps.store.counts() };
    this.#takeBack();
    return { counts: this.#tell() };
  }

  /** Takes back what was said of notifications that are not unread any more. */
  #takeBack(): void {
    const { store, close, alerts } = this.#deps;
    for (const id of this.#popped) {
      if (store.get(id)?.box === 'unread') continue;
      this.#popped.delete(id);
      close(keyOf(id));
    }
    const waiting = new Set(store.unreadSessions());
    for (const sessionId of alerts.standing()) if (!waiting.has(sessionId)) alerts.read(sessionId);
  }
}

const idsOf = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : []);

function startOf(value: unknown): PageStart | null {
  const { lastAt, id } = (value ?? {}) as PageStart;
  return Number.isSafeInteger(lastAt) && Number.isSafeInteger(id) ? { lastAt, id } : null;
}

/** The center as the windows ask for it, and the phones through the same handlers. One clicked opens its session here, so not for a phone. */
function registerNotifications(ipcMain: IpcMainLike, get: () => NotificationCenterLike): void {
  ipcMain.handle('get-notifications', (_event: unknown, box: unknown, before: unknown) => (isBox(box) ? get().page(box, startOf(before)) : WRONG));
  ipcMain.handle('move-notifications', (_event: unknown, ids: unknown, to: unknown) => (isBox(to) ? get().move(idsOf(ids), to) : WRONG));
  ipcMain.handle('move-all-notifications', (_event: unknown, from: unknown, to: unknown, upTo: unknown) => (
    isBox(from) && isBox(to) ? get().moveAll(from, to, Number(upTo)) : WRONG));
  ipcMain.handle('delete-notifications', (_event: unknown, ids: unknown) => get().remove(idsOf(ids)));
  ipcMain.handle('delete-all-notifications', (_event: unknown, box: unknown, upTo: unknown) => (isBox(box) ? get().removeAll(box, Number(upTo)) : WRONG));
  ipcMain.handle('open-notification', (_event: unknown, id: unknown) => get().open(Number(id)));
}

module.exports = { NotificationStore, NotificationCenter, registerNotifications, PAGE_SIZE, MAX_UNREAD_SENT };
