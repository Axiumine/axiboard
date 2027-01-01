// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center: every notification the user got, kept in the
// database until they delete it.
//
// The sessions' own alerts (it needs you, it finished) come from
// session-alerts.ts and share one unread line for each session: a new one takes
// its place and counts. Agents send theirs through notify_user and send_message
// (session-control.ts), a line each, and so does what one of the user's devices
// sends to others (sent-center.ts): a line for each device that gets it, in its
// boxes alone. The windows and the phones
// (remote-notifications.ts) read pages of it and change it here, and hear
// 'notifications-changed' with how many each box has. Which moves a box allows
// is shared/src/notifications-model.ts. What is read here is taken back from the
// system's notifications and from the phones.

import type Database from 'better-sqlite3';
import type { NotificationBox, NotificationChange, NotificationCounts, NotificationPage, OwnCounts, UserNotification } from '../../shared/src/notifications-model';
import { BOXES, actionsFor, isAutomatic, isBox, mayMove } from '../../shared/src/notifications-model';
import { DESKTOP } from '../../shared/src/send-model';
import { wordedAs } from './alert-words';
import type { IpcMainLike } from './ipc/handler-types';
import type { NewNotification, NotificationCenterDeps, NotificationCenterLike, NotificationStoreLike, PageStart, ReceivedNotification, SentFilesLike, SentNotification } from './notification-center-types';
import type { SaidAlert } from './session-alerts';
import { fieldsOf, isList } from '../common/unknown-values';

/** How many notifications one page of a box has. */
const PAGE_SIZE = 200;
/** How many notifications of one session's agent may wait to be read: one that goes round in circles stops there. */
const MAX_UNREAD_SENT = 20;

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTOMATIC = "kind IN ('attention', 'finished')";
const TURNED_OFF = "The user has turned off notifications from agents in Axiboard's settings.";
const TOO_MANY = `The user has ${MAX_UNREAD_SENT} notifications of yours to read. Send no more until they have read some.`;
/** How a session without a name is called. */
const NO_NAME = 'A session';
/** The session a line is from; none for one of Axiboard's own, which is about no session. */
const lineName = (sessionId: string, name: string): string => (sessionId ? name || NO_NAME : '');
const WRONG = { error: 'Wrong notification.' };

interface NotificationRow extends Omit<UserNotification, 'diffId' | 'files' | 'setup' | 'agent'> {
  diffId: string | null;
  shareId: string | null;
  setup: string | null;
  agent: string | null;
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
    movedAt INTEGER NOT NULL,
    setup TEXT,
    agent TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_box ON notifications(box, lastAt, id);
  CREATE INDEX IF NOT EXISTS idx_notifications_session ON notifications(sessionId, box);
`;

/** Columns an older database does not have: whose line it is alone, what was sent, and whose agent setup or agent profile it is about. */
const ADDED = ['target', 'shareId', 'setup', 'agent'];

const COLUMNS = 'id, sessionId, kind, title, body, session, project, diffId, count, box, createdAt, lastAt, shareId, setup, agent';
/** The lines every device shows, and those of one device; with null for it, only the first. */
const SEEN = '(target IS NULL OR target = ?)';

function makeTable(db: Database.Database): void {
  db.exec(SCHEMA);
  const there = new Set(
    db
      .prepare<[], { name: string }>('PRAGMA table_info(notifications)')
      .all()
      .map((column) => column.name),
  );
  for (const column of ADDED) if (!there.has(column)) db.exec(`ALTER TABLE notifications ADD COLUMN ${column} TEXT`);
}

function prepareAll(db: Database.Database) {
  return {
    get: db.prepare<[number, string | null], NotificationRow>(`SELECT ${COLUMNS} FROM notifications WHERE id = ? AND ${SEEN}`),
    page: db.prepare<[NotificationBox, string | null, number, number, number], NotificationRow>(`
      SELECT ${COLUMNS} FROM notifications WHERE box = ? AND ${SEEN} AND (lastAt, id) < (?, ?) ORDER BY lastAt DESC, id DESC LIMIT ?
    `),
    counts: db.prepare<[string | null], { box: NotificationBox; n: number }>(`SELECT box, COUNT(*) AS n FROM notifications WHERE ${SEEN} GROUP BY box`),
    ownCounts: db.prepare<[], { target: string; box: NotificationBox; n: number }>('SELECT target, box, COUNT(*) AS n FROM notifications WHERE target IS NOT NULL GROUP BY target, box'),
    ownUnread: db.prepare<[string], { id: number }>(`
      SELECT id FROM notifications WHERE sessionId = ? AND box = 'unread' AND ${AUTOMATIC} ORDER BY lastAt DESC, id DESC LIMIT 1
    `),
    insert: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO notifications (sessionId, kind, title, body, session, project, diffId, target, shareId, setup, agent, createdAt, lastAt, movedAt)
      VALUES (@sessionId, @kind, @title, @body, @session, @project, @diffId, @target, @shareId, @setup, @agent, @at, @at, @at)
    `),
    raiseAgain: db.prepare<[Record<string, unknown>]>(`
      UPDATE notifications SET kind = @kind, title = @title, body = @body, session = @session, project = @project, diffId = @diffId,
        count = count + 1, lastAt = @at WHERE id = @id
    `),
    reword: db.prepare<[string, number]>('UPDATE notifications SET body = ? WHERE id = ?'),
    move: db.prepare<[NotificationBox, number, number, NotificationBox, string | null]>(`UPDATE notifications SET box = ?, movedAt = ? WHERE id = ? AND box = ? AND ${SEEN}`),
    moveAll: db.prepare<[NotificationBox, number, NotificationBox, number, string | null]>(`UPDATE notifications SET box = ?, movedAt = ? WHERE box = ? AND lastAt <= ? AND ${SEEN}`),
    remove: db.prepare<[number, NotificationBox, string | null]>(`DELETE FROM notifications WHERE id = ? AND box = ? AND ${SEEN}`),
    removeAll: db.prepare<[NotificationBox, number, string | null]>(`DELETE FROM notifications WHERE box = ? AND lastAt <= ? AND ${SEEN}`),
    removeDevice: db.prepare<[string]>('DELETE FROM notifications WHERE target = ?'),
    readSession: db.prepare<[number, string]>(`UPDATE notifications SET box = 'read', movedAt = ? WHERE sessionId = ? AND box = 'unread' AND ${AUTOMATIC}`),
    unreadSessions: db.prepare<[], { sessionId: string }>(`SELECT DISTINCT sessionId FROM notifications WHERE box = 'unread' AND ${AUTOMATIC} ORDER BY sessionId`),
    // What went to more devices is one, and is read once one of them has read it.
    unreadSent: db.prepare<[string], { id: number }>(`
      SELECT MIN(id) AS id FROM notifications WHERE sessionId = ? AND NOT ${AUTOMATIC} GROUP BY COALESCE(shareId, id) HAVING SUM(box <> 'unread') = 0
    `),
    rekey: db.prepare<[string, string]>('UPDATE notifications SET sessionId = ? WHERE sessionId = ?'),
    archiveOld: db.prepare<[number, number]>("UPDATE notifications SET box = 'archived', movedAt = ? WHERE box = 'read' AND movedAt <= ?"),
    deleteOld: db.prepare<[number]>("DELETE FROM notifications WHERE box = 'archived' AND movedAt <= ?"),
  };
}

const NO_FILES: SentFilesLike = { ofShare: () => [], clean: () => undefined, expire: () => undefined };
const none = (): NotificationCounts => ({ unread: 0, read: 0, archived: 0 });

/** The notifications of an open database, whose table it makes when it is not there; as the computer sees them, or the device of `seenBy`. */
class NotificationStore implements NotificationStoreLike {
  readonly #db: Database.Database;
  readonly #files: SentFilesLike;
  readonly #device: string | null;
  readonly #stmts: ReturnType<typeof prepareAll>;

  constructor(db: Database.Database, files: SentFilesLike = NO_FILES, seen?: { device: string | null; stmts: ReturnType<typeof prepareAll> }) {
    if (!seen) makeTable(db);
    this.#db = db;
    this.#files = files;
    this.#device = seen ? seen.device : DESKTOP;
    this.#stmts = seen?.stmts ?? prepareAll(db);
  }

  /** The same notifications for another device; with null, only those every device shows. */
  seenBy(device: string | null): NotificationStore {
    return new NotificationStore(this.#db, this.#files, { device, stmts: this.#stmts });
  }

  get(id: number): UserNotification | null {
    const row = this.#stmts.get.get(id, this.#device);
    return row ? this.#notificationOf(row) : null;
  }

  counts(): NotificationCounts {
    const out = none();
    for (const { box, n } of this.#stmts.counts.all(this.#device)) out[box] = n;
    return out;
  }

  /** How many of its own each device has. */
  ownCounts(): OwnCounts {
    const out: OwnCounts = {};
    for (const { target, box, n } of this.#stmts.ownCounts.all()) {
      const counts = out[target] ?? none();
      counts[box] = n;
      out[target] = counts;
    }
    return out;
  }

  /** Newest first, from the start of the box or after `before`. */
  page(box: NotificationBox, before?: PageStart | null): NotificationPage {
    const rows = this.#stmts.page.all(box, this.#device, before?.lastAt ?? Number.MAX_SAFE_INTEGER, before?.id ?? 0, PAGE_SIZE + 1);
    return { items: rows.slice(0, PAGE_SIZE).map((row) => this.#notificationOf(row)), counts: this.counts(), more: rows.length > PAGE_SIZE };
  }

  /** Adds it, or raises again the unread line its session has for its own alerts. Returns the line's id. */
  add(notification: NewNotification): number {
    const row = { ...notification, diffId: notification.diffId ?? null, target: notification.target ?? null, shareId: notification.shareId ?? null, setup: notification.setup ?? null, agent: notification.agent ?? null };
    return this.#once(() => {
      const open = isAutomatic(notification.kind) ? this.#stmts.ownUnread.get(notification.sessionId) : undefined;
      if (!open) return Number(this.#stmts.insert.run(row).lastInsertRowid);
      this.#stmts.raiseAgain.run({ ...row, id: open.id });
      return open.id;
    });
  }

  /** New words for the session's unread alert, when it has one. */
  reword(sessionId: string, body: string): void {
    const open = this.#stmts.ownUnread.get(sessionId);
    if (open) this.#stmts.reword.run(body, open.id);
  }

  /** How many of them moved: those that were in `from`. */
  move(ids: readonly number[], from: NotificationBox, to: NotificationBox, at: number): number {
    return this.#once(() => ids.reduce((moved, id) => moved + this.#stmts.move.run(to, at, id, from, this.#device).changes, 0));
  }

  /** A whole box, but what was raised after `upTo`. */
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number, at: number): number {
    return this.#stmts.moveAll.run(to, at, from, upTo, this.#device).changes;
  }

  remove(ids: readonly number[], box: NotificationBox): number {
    return this.#removing(() => ids.reduce((removed, id) => removed + this.#stmts.remove.run(id, box, this.#device).changes, 0));
  }

  removeAll(box: NotificationBox, upTo: number): number {
    return this.#removing(() => this.#stmts.removeAll.run(box, upTo, this.#device).changes);
  }

  /** A device that is paired no more: what it was sent goes. */
  removeDevice(device: string): void {
    this.#removing(() => this.#stmts.removeDevice.run(device).changes);
  }

  /** The session was looked at: its own alerts are read. What its agent sent is not. */
  readSession(sessionId: string, at: number): number {
    return this.#stmts.readSession.run(at, sessionId).changes;
  }

  /** The sessions with alerts of their own still unread. */
  unreadSessions(): string[] {
    return this.#stmts.unreadSessions.all().map((row) => row.sessionId);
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
    this.#files.expire();
    return this.#removing(() => {
      const deleted = deleteDays > 0 ? this.#stmts.deleteOld.run(now - deleteDays * DAY_MS).changes : 0;
      const archived = archiveDays > 0 ? this.#stmts.archiveOld.run(now, now - archiveDays * DAY_MS).changes : 0;
      return deleted + archived;
    });
  }

  /**
   * In one transaction, which waits for its turn to write before it reads: one that began by reading is refused at once
   * ("database is locked") when the indexing worker has written meanwhile, and the notification would be lost.
   */
  #once<T>(change: () => T): T {
    return this.#db.transaction(change).immediate();
  }

  /** So too, and then the files whose last notification went. */
  #removing(change: () => number): number {
    const removed = this.#once(change);
    if (removed > 0) this.#files.clean();
    return removed;
  }

  #notificationOf({ diffId, shareId, setup, agent, sessionId, ...row }: NotificationRow): UserNotification {
    // What was sent is about no session, also when an agent sent it.
    return { ...row, sessionId: row.kind === 'sent' ? '' : sessionId, ...(diffId ? { diffId } : {}), ...(shareId ? { files: this.#files.ofShare(shareId) } : {}), ...(setup ? { setup } : {}), ...(agent ? { agent } : {}) };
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

  /** The words of an alert that was recorded, when they come after it. */
  reword({ sessionId, body }: SaidAlert): void {
    this.#deps.store.reword(sessionId, body);
    this.#tell();
  }

  /**
   * An agent's notification: { id }, or the sentence that tells it why not. With `always` the choice about agents and
   * the cap do not hold it back (the factory's, of what the user must learn of); with `evenSeen` it pops up with its
   * session in front too.
   */
  send(sessionId: string, { kind, title, body, setup, agent }: SentNotification, options: { always?: boolean; evenSeen?: boolean } = {}): { id: number } | { error: string } {
    const { store, about, isSeen } = this.#deps;
    if (options.always !== true) {
      const sender = this.sender(sessionId);
      if ('error' in sender) return sender;
    }
    const at = this.#now();
    const { session: name, project } = about(sessionId);
    const session = lineName(sessionId, name);
    const id = store.add({ sessionId, kind, title, body, session, project, at, ...(setup ? { setup } : {}), ...(agent ? { agent } : {}) });
    this.#tell();
    if (options.evenSeen === true || !isSeen(sessionId)) this.#popUp(id, { sessionId, title, body: body || session, at, setup, agent });
    return { id };
  }

  sender(sessionId: string): { name: string } | { error: string } {
    const { store, settings, about } = this.#deps;
    if (!settings().notifyAgents) return { error: TURNED_OFF };
    if (store.unreadSent(sessionId) >= MAX_UNREAD_SENT) return { error: TOO_MANY };
    return { name: about(sessionId).session || NO_NAME };
  }

  /** What one device sent, or an agent to some: a line for each that gets it. The computer's own pops up here; the others are told by who sends (sent-center.ts). */
  receive(devices: readonly string[], { title, body, summary, shareId, sessionId = '' }: ReceivedNotification): Map<string, UserNotification> {
    const { store } = this.#deps;
    const at = this.#now();
    const got = new Map<string, UserNotification>();
    for (const target of devices) {
      const id = store.add({ sessionId, kind: 'sent', title, body, session: title, project: null, target, shareId, at });
      const stored = store.seenBy(target).get(id);
      if (stored) got.set(target, stored);
    }
    this.#tell();
    const here = got.get(DESKTOP);
    if (here) this.#show(here.id, { sessionId: '', title, body: summary });
    return got;
  }

  /** One clicked: read, with its session in front; `opened` is false when there is none any more. What a device sent opens the list, where it is still to be read. */
  open(id: number): { opened: boolean } {
    const item = this.#deps.store.get(id);
    if (!item) return { opened: false };
    if (item.kind === 'sent') {
      this.#deps.openList();
      return { opened: true };
    }
    if (item.box === 'unread') this.move([id], 'read');
    if (item.agent) {
      this.#deps.openAgent?.(item.agent);
      return { opened: true };
    }
    if (item.setup) {
      this.#deps.openSetup?.(item.setup);
      return { opened: true };
    }
    return { opened: this.#deps.openSession(item.sessionId) };
  }

  // What follows is asked by the computer's windows or, with `device`, by a phone: each changes and counts what it shows.

  page(box: NotificationBox, before?: PageStart | null, device: string | null = DESKTOP): NotificationPage {
    const { store, settings } = this.#deps;
    const found = store.seenBy(device).page(box, before);
    // The computer and the phones list no more of the agent's words than their own alerts carry.
    const { agentTextComputer, agentTextPhone } = settings();
    if (device === DESKTOP ? agentTextComputer : agentTextPhone) return found;
    return { ...found, items: found.items.map((item) => (item.kind === 'attention' || item.kind === 'finished' ? wordedAs(item, false) : item)) };
  }

  /** Moves each to a box, where its own has a button for it; the others stay. */
  move(ids: readonly number[], to: NotificationBox, device: string | null = DESKTOP): NotificationChange {
    const store = this.#deps.store.seenBy(device);
    const from = BOXES.map((box) => box.key).filter((box) => mayMove(box, to));
    return this.#changed(
      from.reduce((moved, box) => moved + store.move(ids, box, to, this.#now()), 0),
      store,
    );
  }

  /** A whole box, but what was raised after `upTo`: the user had not seen it. */
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number, device: string | null = DESKTOP): NotificationChange {
    if (!actionsFor(from).all.some((action) => action.to === to)) return { error: `The ${from} notifications cannot all go there.` };
    const store = this.#deps.store.seenBy(device);
    return this.#changed(store.moveAll(from, to, upTo, this.#now()), store);
  }

  /** Only archived ones are deleted one by one. */
  remove(ids: readonly number[], device: string | null = DESKTOP): NotificationChange {
    const store = this.#deps.store.seenBy(device);
    return this.#changed(store.remove(ids, 'archived'), store);
  }

  removeAll(box: NotificationBox, upTo: number, device: string | null = DESKTOP): NotificationChange {
    const store = this.#deps.store.seenBy(device);
    return this.#changed(store.removeAll(box, upTo), store);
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

  /** A broadcast.ts event: a session keeps its notifications when its id changes, and a phone that is removed leaves none of its own. */
  hear(channel: string, args: unknown[]): void {
    const [from, to] = args;
    if (channel === 'remote-device-removed' && typeof from === 'string') this.#deps.store.removeDevice(from);
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    if (typeof from === 'string' && typeof to === 'string' && to && from !== to) this.#deps.store.rekey(from, to);
  }

  /** The computer's notification and the phones'. */
  #popUp(id: number, { at, setup, agent, ...words }: { sessionId: string; title: string; body: string; at: number; setup: string | undefined; agent: string | undefined }): void {
    this.#show(id, words);
    // A phone from before the notification centre knows this event, and this kind.
    this.#deps.emit('session-alert', { ...words, kind: 'attention', at, notificationId: id, ...(setup ? { setup } : {}), ...(agent ? { agent } : {}) });
  }

  #show(id: number, words: { sessionId: string; title: string; body: string }): void {
    this.#popped.add(id);
    this.#deps.show({ ...words, key: keyOf(id) }, () => {
      this.open(id);
    });
  }

  /** Every window and phone hears how many there are: those all of them show, then what each has of its own (countsFor). */
  #tell(): void {
    const { store, emit } = this.#deps;
    const own = store.ownCounts();
    emit('notifications-changed', store.seenBy(null).counts(), ...(Object.keys(own).length ? [own] : []));
  }

  /** After a change of `touched` notifications, which everyone hears when any did: the counts of who asked for it. */
  #changed(touched: number, store: NotificationStoreLike = this.#deps.store): { counts: NotificationCounts } {
    if (touched > 0) {
      this.#takeBack();
      this.#tell();
    }
    return { counts: store.counts() };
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

const isWhole = (value: unknown): value is number => Number.isSafeInteger(value);

const idsOf = (value: unknown): number[] => (isList(value) ? value.filter(isWhole) : []);

function startOf(value: unknown): PageStart | null {
  const { lastAt, id } = fieldsOf(value);
  return isWhole(lastAt) && isWhole(id) ? { lastAt, id } : null;
}

/** The center as the windows ask for it, and the phones through the same handlers. One clicked opens its session here, so not for a phone. */
function registerNotifications(ipcMain: IpcMainLike, get: () => NotificationCenterLike): void {
  ipcMain.handle('get-notifications', (_event: unknown, box: unknown, before: unknown) => (isBox(box) ? get().page(box, startOf(before)) : WRONG));
  ipcMain.handle('move-notifications', (_event: unknown, ids: unknown, to: unknown) => (isBox(to) ? get().move(idsOf(ids), to) : WRONG));
  ipcMain.handle('move-all-notifications', (_event: unknown, from: unknown, to: unknown, upTo: unknown) => (isBox(from) && isBox(to) ? get().moveAll(from, to, Number(upTo)) : WRONG));
  ipcMain.handle('delete-notifications', (_event: unknown, ids: unknown) => get().remove(idsOf(ids)));
  ipcMain.handle('delete-all-notifications', (_event: unknown, box: unknown, upTo: unknown) => (isBox(box) ? get().removeAll(box, Number(upTo)) : WRONG));
  ipcMain.handle('open-notification', (_event: unknown, id: unknown) => get().open(Number(id)));
}

export { NotificationStore, NotificationCenter, registerNotifications, PAGE_SIZE, MAX_UNREAD_SENT };
