// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of notification-center.ts, for what uses it and for what it uses.
import type { NotificationBox, NotificationChange, NotificationCounts, NotificationKind, NotificationPage, OwnCounts, SentFile, UserNotification } from '../../shared/src/notifications-model';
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
  /** The project whose agent setup changed: a click shows the differences. */
  setup?: string;
  /** The agent profile and the tab of its page it is about (agents/knowledge.ts): a click shows them. */
  agent?: string;
  /** The one device it is for (send-model.ts); every device shows one without. */
  target?: string;
  /** What was sent, the same for each device that got it: its files are found by it. */
  shareId?: string;
  at: number;
}

/** The files that came with what was sent (sent-files.ts), as the notifications that name them need them. */
export interface SentFilesLike {
  ofShare(shareId: string): SentFile[];
  /** Files no notification names any more go. */
  clean(): void;
  /** Files too old go. */
  expire(): void;
}

/** Where a page starts: after this notification, in the order of the list. */
export type PageStart = Pick<UserNotification, 'lastAt' | 'id'>;

/**
 * The notifications of an open database (notification-center.ts says what each
 * does), as one device sees them: those every device shows, and its own.
 */
export interface NotificationStoreLike {
  seenBy(device: string | null): NotificationStoreLike;
  ownCounts(): OwnCounts;
  removeDevice(device: string): void;
  get(id: number): UserNotification | null;
  counts(): NotificationCounts;
  page(box: NotificationBox, before?: PageStart | null): NotificationPage;
  add(notification: NewNotification): number;
  /** New words for the session's unread alert, when it has one. */
  reword(sessionId: string, body: string): void;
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
  /** The project whose agent setup changed (app/agent-setup-wiring.ts). */
  setup?: string;
  /** The agent profile and the tab it is about, as `<id>/<tab>`. */
  agent?: string;
}

/** What one device sent to others (sent-center.ts). */
export interface ReceivedNotification {
  title: string;
  body: string;
  /** Its words in the system's notification. */
  summary: string;
  shareId: string;
  /** The session whose agent sent it, which it counts for (`sender`). No device is told. */
  sessionId?: string;
}

/** The settings the centre follows (settings-model.ts). */
export interface NotificationSettings {
  notifyAgents: boolean;
  notificationsArchiveDays: number;
  notificationsDeleteDays: number;
  /** The agent's words go to the computer and to the phones (Settings); false puts the fixed sentence in what that one lists. */
  agentTextComputer: boolean;
  agentTextPhone: boolean;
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
  /** Brings the notification center's own window in front. */
  openList: () => void;
  /** Shows what changed in a project's agent setup. */
  openSetup?: (projectId: string) => void;
  /** Shows the tab of an agent's page. */
  openAgent?: (target: string) => void;
  now?: () => number;
}

/** The notification center, as the windows, the phones, the sessions and the alerts use it. */
export interface NotificationCenterLike {
  record(alert: SaidAlert): void;
  /** New words for the alert a session has unread, without raising it again. */
  reword(alert: SaidAlert): void;
  /**
   * `always` delivers it whatever the user chose for agents and however many of the session they have not read: for
   * what they must learn of. `evenSeen` pops it up with its session in front too.
   */
  send(sessionId: string, sent: SentNotification, options?: { always?: boolean; evenSeen?: boolean }): { id: number } | { error: string };
  /** The name an agent goes by with the user, or the sentence that tells it why it may not write to them now. */
  sender(sessionId: string): { name: string } | { error: string };
  receive(devices: readonly string[], received: ReceivedNotification): Map<string, UserNotification>;
  open(id: number): { opened: boolean };
  page(box: NotificationBox, before?: PageStart | null, device?: string | null): NotificationPage;
  move(ids: readonly number[], to: NotificationBox, device?: string | null): NotificationChange;
  moveAll(from: NotificationBox, to: NotificationBox, upTo: number, device?: string | null): NotificationChange;
  remove(ids: readonly number[], device?: string | null): NotificationChange;
  removeAll(box: NotificationBox, upTo: number, device?: string | null): NotificationChange;
  seen(sessionId: string): void;
  unreadSessions(): string[];
  sweep(): void;
  hear(channel: string, args: unknown[]): void;
}
