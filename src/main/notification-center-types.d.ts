// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of notification-center.ts, which stays CommonJS for main.ts to
// require (an export there would make esbuild treat it as an ES module).
import type Database from 'better-sqlite3';
import type { NotificationBox, NotificationChange, NotificationCounts, NotificationKind, NotificationPage, UserNotification } from '../../shared/src/notifications-model';
import type { IpcMainLike } from './ipc/handler-types';
import type { SaidAlert } from './session-alerts';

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

/** The notifications of an open database (notification-center.ts says what each does). */
export interface NotificationStoreLike {
  get(id: number): UserNotification | null;
  counts(): NotificationCounts;
  page(box: NotificationBox, before?: PageStart | null): NotificationPage;
  add(notification: NewNotification): number;
  move(ids: readonly number[], from: NotificationBox, to: NotificationBox, at: number): number;
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number, at: number): number;
  remove(ids: readonly number[], box: NotificationBox): number;
  removeAll(box: NotificationBox, upTo: number): number;
  readSession(sessionId: string, at: number): number;
  unreadSessions(): string[];
  unreadSent(sessionId: string): number;
  rekey(from: string, to: string): void;
  sweep(days: { archiveDays: number; deleteDays: number }, now: number): number;
}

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

export interface NotificationCenterDeps {
  store: NotificationStoreLike;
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

/** The notification center, as the windows, the phones, the sessions and the alerts use it. */
export interface NotificationCenterLike {
  record(alert: SaidAlert): void;
  send(sessionId: string, sent: SentNotification): { id: number } | { error: string };
  open(id: number): { opened: boolean };
  page(box: NotificationBox, before?: PageStart | null): NotificationPage;
  move(ids: readonly number[], to: NotificationBox): NotificationChange;
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number): NotificationChange;
  remove(ids: readonly number[]): NotificationChange;
  removeAll(box: NotificationBox, upTo: number): NotificationChange;
  seen(sessionId: string): void;
  unreadSessions(): string[];
  sweep(): void;
  hear(channel: string, args: unknown[]): void;
}

export interface NotificationCenterModule {
  NotificationStore: new (db: Database.Database) => NotificationStoreLike;
  NotificationCenter: new (deps: NotificationCenterDeps) => NotificationCenterLike;
  registerNotifications: (ipcMain: IpcMainLike, get: () => NotificationCenterLike) => void;
}
