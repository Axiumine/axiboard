// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre: every notification the user got, kept until they
// delete it. The sessions' own alerts come from session-alerts.ts; agents send
// theirs through notify_user and send_message (session-control.ts). The
// windows and the phones read pages of it and change it here, and hear
// 'notifications-changed' with how many each box has. What is read here is
// taken back from the system's notifications and from the phones.

import type { NotificationBox, NotificationChange, NotificationCounts, NotificationKind, NotificationPage } from '../../shared/src/notifications-model';
import { BOXES, actionsFor, mayMove } from '../../shared/src/notifications-model';
import type { NotificationStore, PageStart } from './notification-store';
import type { SaidAlert } from './session-alerts';

/** How many notifications of one session's agent may wait to be read: one that goes round in circles stops there. */
export const MAX_UNREAD_SENT = 20;

const TURNED_OFF = 'The user has turned off notifications from agents in Axiboard\'s settings.';
const TOO_MANY = `The user has ${MAX_UNREAD_SENT} notifications of yours to read. Send no more until they have read some.`;

/** What an agent sends: notify_user's, or a message to the user. */
export interface SentNotification {
  kind: Extract<NotificationKind, 'agent' | 'message'>;
  title: string;
  body: string;
}

/** The settings the centre follows (settings-model.ts). */
export interface NotificationSettings {
  notifyAgents: boolean;
  notificationsArchiveDays: number;
  notificationsDeleteDays: number;
}

export interface UserNotificationsDeps {
  store: NotificationStore;
  emit: (channel: string, ...args: unknown[]) => void;
  settings: () => NotificationSettings;
  /** The session's name ('' without one) and its project's. */
  about: (sessionId: string) => { session: string; project: string | null };
  /** Someone has the session in front, here or on a phone. */
  isSeen: (sessionId: string) => boolean;
  /** The computer's own notification, and its end (desktop-notifications.ts). */
  show: (alert: { sessionId: string; title: string; body: string; key: string }, click: () => void) => void;
  close: (key: string) => void;
  /** The sessions' own alerts that stand, and the end of one (session-alerts.ts). */
  alerts: { standing: () => string[]; read: (sessionId: string) => void };
  /** Brings the session in front; false when Axiboard has it no more. */
  openSession: (sessionId: string) => boolean;
  now?: () => number;
}

const keyOf = (id: number): string => `notification:${id}`;

export class UserNotifications {
  readonly #deps: UserNotificationsDeps;
  readonly #now: () => number;
  /** What agents sent that the system may still show: notification ids. */
  readonly #popped = new Set<number>();

  constructor(deps: UserNotificationsDeps) {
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
