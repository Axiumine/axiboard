// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** The part of window.api that reads and changes the notification center (types.ts has the rest). */
export interface NotificationsApi {
  getNotifications(box: unknown, before?: unknown): Promise<unknown>;
  moveNotifications(ids: unknown, to: unknown): Promise<unknown>;
  moveAllNotifications(from: unknown, to: unknown, upTo: unknown): Promise<unknown>;
  deleteNotifications(ids: unknown): Promise<unknown>;
  deleteAllNotifications(box: unknown, upTo: unknown): Promise<unknown>;
  openNotification(id: unknown): Promise<unknown>;
  onNotificationsChanged(callback: (counts: unknown, own: unknown) => void): () => void;
}
