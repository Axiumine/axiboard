// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { PermissionCall } from '../../../shared/src/permission-call';
import type { NotificationBox, NotificationChange, NotificationCounts, NotificationPage, OwnCounts } from '../../../shared/src/notifications-model';

/** A question an agent still waits on: `text` is its first, `more` how many others the call asks. */
export interface OpenQuestion {
  sessionId: string;
  callId: string;
  session: string;
  project: string | null;
  text: string;
  more: number;
  at: number;
  /** The user took it off the list, and the agent waits on it still. */
  isDismissed?: true;
}

/** The part of window.api that reads and changes the notification center (types.ts has the rest). */
export interface NotificationsApi {
  getNotifications(box: NotificationBox, before?: { lastAt: number; id: number }): Promise<NotificationPage>;
  moveNotifications(ids: number[], to: NotificationBox): Promise<NotificationChange>;
  moveAllNotifications(from: NotificationBox, to: NotificationBox, upTo: number): Promise<NotificationChange>;
  deleteNotifications(ids: number[]): Promise<NotificationChange>;
  deleteAllNotifications(box: NotificationBox, upTo: number): Promise<NotificationChange>;
  openNotification(id: number): Promise<{ opened: boolean }>;
  /** The newest first; none while Settings › Features has them off. */
  getOpenQuestions(): Promise<OpenQuestion[]>;
  dismissOpenQuestion(callId: string): Promise<void>;
  /** What a session of Claude Code asks a permission for; null when that is not certain. */
  getAskedPermission(sessionId: string): Promise<PermissionCall | null>;
  /** Answers it in the session's terminal, if it still asks for that call. */
  answerPermission(sessionId: string, callId: string, yes: boolean): Promise<{ ok: true } | { error: string }>;
  openQuestionSession(sessionId: string): Promise<{ opened: boolean }>;
  /** How many every device shows, and what each has of its own (countsFor). */
  onNotificationsChanged(callback: (counts: NotificationCounts, own?: OwnCounts) => void): () => void;
  /** What the terminal of a session notifies. */
  onTerminalNotification: (callback: (sessionId: string, message: string, kind: unknown) => void) => () => void;
}
