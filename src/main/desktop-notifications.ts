// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's side of session alerts (session-alerts.js): whether someone is
// looking at a session here, and the system notification when nobody is.

import type { BrowserWindow, Notification as ElectronNotification, PowerMonitor } from 'electron';
import { fieldsOf } from '../common/unknown-values';

// Longer without a key or a mouse move than this, and the one at the computer is away.
export const AWAY_AFTER_SECONDS = 120;

interface LookingCheckDeps {
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleState'>;
  focusedWindow: () => BrowserWindow | null | undefined;
  mainWindow: () => BrowserWindow | null | undefined;
  frontSessionId: () => string | null | undefined;
  sessionWindow: (sessionId: string) => BrowserWindow | null | undefined;
}

/**
 * Whether a session is in front of someone: its window has the focus, shows
 * it, and the computer is in use.
 *
 * deps: powerMonitor (Electron's), focusedWindow(), mainWindow(),
 * frontSessionId() (the main window's), sessionWindow(sessionId)
 * (session-windows.js).
 */
export function createLookingCheck({ powerMonitor, focusedWindow, mainWindow, frontSessionId, sessionWindow }: LookingCheckDeps) {
  return function isLooking(sessionId: string): boolean {
    const focused = focusedWindow();
    if (!focused) return false;
    // 'unknown' (some Linux desktops) counts as in use.
    const idle = powerMonitor.getSystemIdleState(AWAY_AFTER_SECONDS);
    if (idle === 'idle' || idle === 'locked') return false;
    if (focused === mainWindow()) return frontSessionId() === sessionId;
    return focused === sessionWindow(sessionId);
  };
}

/** What a session alert (session-alerts.js) gives the notification. */
interface NotificationAlert {
  sessionId: string;
  title: string;
  body: string;
  /** Beside its session's own notification rather than in its place, under this name (close takes it). */
  key?: string;
  /** Without a sound: it says again, in better words, what was said. */
  silent?: boolean;
}

interface DesktopNotificationsDeps {
  Notification: typeof ElectronNotification;
  enabled: () => boolean;
  open: (sessionId: string) => void;
  log: { warn(message: string): void };
}

/**
 * One system notification per session, and one per `key` (what an agent sent):
 * a newer one replaces it, a click opens the session, or does `click`.
 *
 * deps: Notification (Electron's), enabled() (the setting), open(sessionId),
 * log ({ warn }).
 */
export function createDesktopNotifications({ Notification, enabled, open, log }: DesktopNotificationsDeps) {
  // Held until replaced or closed: a notification that is collected loses its click.
  const shown = new Map<string, ElectronNotification>(); // session id or key → Notification

  function close(key: string): void {
    const notification = shown.get(key);
    if (!notification) return;
    shown.delete(key);
    try { notification.close(); } catch {}
  }

  function show(alert: NotificationAlert, click: () => void = () => open(alert.sessionId)): void {
    const key = alert.key ?? alert.sessionId;
    close(key);
    if (!enabled() || !Notification.isSupported()) return;
    try {
      // No icon of its own: the system shows the app's, as installed.
      const notification = new Notification({ title: alert.title, body: alert.body, ...(alert.silent ? { silent: true } : {}) });
      notification.on('click', click);
      notification.on('failed', (_event: unknown, error: string) => log.warn(`[notifications] ${error}`));
      shown.set(key, notification);
      notification.show();
    } catch (err) {
      log.warn(`[notifications] could not show one: ${String(fieldsOf(err).message || err)}`);
    }
  }

  return { show, close };
}
