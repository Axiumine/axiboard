// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type {
  NotificationBox, NotificationChange, NotificationCounts, NotificationPage, OwnCounts,
} from '../../../shared/src/notifications-model';

/** The part of window.api that reads and changes the notification center (types.ts has the rest). */
export interface NotificationsApi {
  getNotifications(box: NotificationBox, before?: { lastAt: number; id: number }): Promise<NotificationPage>;
  moveNotifications(ids: number[], to: NotificationBox): Promise<NotificationChange>;
  moveAllNotifications(from: NotificationBox, to: NotificationBox, upTo: number): Promise<NotificationChange>;
  deleteNotifications(ids: number[]): Promise<NotificationChange>;
  deleteAllNotifications(box: NotificationBox, upTo: number): Promise<NotificationChange>;
  openNotification(id: number): Promise<{ opened: boolean }>;
  /** How many every device shows, and what each has of its own (countsFor). */
  onNotificationsChanged(callback: (counts: NotificationCounts, own?: OwnCounts) => void): () => void;
}
