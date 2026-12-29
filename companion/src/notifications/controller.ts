// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

import { isDemo } from '@/demo/demo';
import '@/remote/random';
import { queryClient } from '@/remote/query';
import { sessionTitle, type Folder } from '@/sessions/model';
import { hasCapability, onDesktopEvent, request, useConnection } from '@/store/connection';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { useNotificationPrefs } from '@/store/notificationPrefs';

import { keepAliveAvailable, registerKeepAliveWork, startKeepAlive, startsOnScreenOnly, stopKeepAlive, updateKeepAlive } from '../../modules/axiboard-keepalive';
import { useAlertBanner } from './banner';
import { alertOf, missedSent, readSent, type CenterAlert } from './center';
import { inFront, onFront } from './front';
import { alertFromEvent, catchUp, keepAliveText, onScreen, readAlert, type SessionAlert } from './model';
import { unreadPage } from './own';
import { dismiss, dismissSent, notificationsAllowed, present, setUpNotifications, shownAlerts, shownSent } from './presenter';

// The phone's notifications, from the start of the app and apart from any
// screen, so they keep coming while it is in the background: what the computer
// says becomes a system notification, and the keep-alive service holds the
// connection that brings it. When the system may not show notifications (the
// permission was refused, or not given yet), the app on
// screen shows the alert as a banner instead (components/AttentionToast.tsx).

/** How often the connection held in the background is checked: a network change can leave it silently dead. */
export const HEARTBEAT_MS = 45_000;

let started = false;
/** The handler and the Android channel: nothing is asked or shown before them. */
let ready: Promise<void> = Promise.resolve();
let allowed = false;
let asked = false;
let keptAlive: string | null = null; // the words on the service's notification, while it runs
const had = new Map<string, number | undefined>(); // session → the alert the phone has had

/** A computer that raises alerts of its own; an older one is followed through its events. */
const computerAlerts = () => hasCapability(useConnection.getState().status, 'get-session-alerts');
const quiet = (work: Promise<unknown>) => {
  work.catch(() => {});
};

function titleOf(sessionId: string): string {
  const folders = queryClient.getQueryData<Folder[]>(['projects']) || [];
  const session = folders.flatMap((f) => f.sessions).find((s) => s.sessionId === sessionId);
  return session ? sessionTitle(session) : 'A session';
}

/** The last notification of each computer's center this phone knew of, kept from one run to the next. */
const lastSent = (): Record<string, number> => (loadPrefs().lastNotification as Record<string, number> | undefined) ?? {};
function knowsUpTo(id: number): void {
  const computer = useConnection.getState().desktop?.deviceId;
  if (computer && id > (lastSent()[computer] ?? -1)) savePrefs({ lastNotification: { ...lastSent(), [computer]: id } });
}

/** What an agent sent, or another device, has its own place beside the sessions' alerts, which do not take it back. */
function show(alert: CenterAlert): void {
  if (alert.notificationId === undefined) had.set(alert.sessionId, alert.at);
  else knowsUpTo(alert.notificationId);
  if (!useNotificationPrefs.getState().enabled) return;
  if (onScreen(alert.sessionId, { foreground: inFront(), viewing: useConnection.getState().viewing })) return;
  // No notification can come: the banner says it, while the app is open.
  if (!allowed) {
    if (inFront()) useAlertBanner.getState().show(alert);
    return;
  }
  quiet(present(alert));
}

function takeBack(sessionId: string): void {
  had.delete(sessionId);
  useAlertBanner.getState().hide(sessionId);
  quiet(dismiss(sessionId));
}

/** Another computer, or notifications turned off: nothing agents or devices sent stays in the system's list. */
async function takeBackSent(): Promise<void> {
  for (const id of await shownSent()) quiet(dismissSent(id));
}

/** What was sent here that was read, archived or deleted anywhere goes from the system's list here. */
async function takeBackRead(): Promise<void> {
  const shown = await shownSent();
  if (!shown.length) return;
  const { items } = await unreadPage();
  const unread = new Set(items.map((item) => item.id));
  for (const id of shown) if (!unread.has(id)) quiet(dismissSent(id));
}

/** Connected again: what was sent here meanwhile is shown, unless the app is on screen, where the tab's number says it. */
async function catchUpWithCenter(): Promise<void> {
  const { status, desktop } = useConnection.getState();
  // The demo's are made up: nothing of them goes to the system, and nothing of it is kept.
  if (!desktop || isDemo(desktop) || !hasCapability(status, 'get-notifications')) return;
  const { items } = await unreadPage();
  const { missed, last } = missedSent(items, lastSent()[desktop.deviceId] ?? null);
  if (!inFront()) for (const alert of missed) show(alert);
  knowsUpTo(last);
  await takeBackRead();
}

function hear(event: string, args: any[]): void {
  if (event === 'notifications-changed') {
    quiet(takeBackRead());
    return;
  }
  if (event === 'notification-sent') {
    const sent = readSent(args[0]);
    if (sent) show(alertOf(sent));
    return;
  }
  if (computerAlerts()) {
    if (event === 'session-alert') {
      const alert = readAlert(args[0]);
      if (alert) show(alert);
    } else if (event === 'session-alert-cleared' && typeof args[0] === 'string') {
      takeBack(args[0]);
    }
    return;
  }
  const alert = alertFromEvent(event, args, titleOf);
  if (alert) show(alert);
  else if (event === 'cli-busy-state' && args[1] && typeof args[0] === 'string') takeBack(args[0]);
}

/** Connected again: what was raised while away is shown, what was read meanwhile goes. */
async function catchUpWithComputer(): Promise<void> {
  if (!computerAlerts()) return;
  const answer = await request('get-session-alerts');
  const standing = (Array.isArray(answer) ? answer : []).map(readAlert).filter((a): a is SessionAlert => !!a);
  const known = new Map([...(await shownAlerts()), ...had]);
  const { missed, gone } = catchUp(known, standing);
  for (const sessionId of gone) takeBack(sessionId);
  for (const alert of missed) {
    // With the app on screen the lists already show them: no banners for old news.
    if (inFront()) had.set(alert.sessionId, alert.at);
    else show(alert);
  }
}

/** Start, rename or stop the keep-alive service, as the settings and the connection are now. */
function syncKeepAlive(): void {
  if (!keepAliveAvailable) return;
  const { desktop, status } = useConnection.getState();
  const { enabled, background } = useNotificationPrefs.getState();
  if (!desktop || isDemo(desktop) || !enabled || !background || !allowed || status.state === 'rejected') {
    if (keptAlive !== null) {
      keptAlive = null;
      stopKeepAlive();
    }
    return;
  }
  const text = keepAliveText(status, desktop.name);
  if (keptAlive === null) {
    if ((!startsOnScreenOnly || inFront()) && startKeepAlive(text)) keptAlive = text;
  } else if (keptAlive !== text) {
    keptAlive = text;
    updateKeepAlive(text);
  }
}

/** Read the permission (asking once per run, on screen, for a paired computer), then settle the service. */
async function refreshNotificationPermission(): Promise<void> {
  await ready;
  const { desktop } = useConnection.getState();
  const ask = !asked && inFront() && !!desktop && !isDemo(desktop) && useNotificationPrefs.getState().enabled;
  if (ask) asked = true;
  allowed = await notificationsAllowed(ask);
  useNotificationPrefs.getState().setAllowed(allowed);
  syncKeepAlive();
}

export function startNotifications(): void {
  if (started) return;
  started = true;
  onDesktopEvent(hear);

  registerKeepAliveWork(() => {
    const beat = setInterval(() => useConnection.getState().checkConnection(), HEARTBEAT_MS);
    return () => clearInterval(beat);
  });

  useConnection.subscribe((state, previous) => {
    if (state.desktop?.deviceId !== previous.desktop?.deviceId) {
      for (const sessionId of [...had.keys()]) takeBack(sessionId);
      quiet(takeBackSent());
      quiet(refreshNotificationPermission());
    }
    // Opening a session reads its notification.
    if (state.viewing && state.viewing !== previous.viewing) takeBack(state.viewing);
    if (state.status !== previous.status) {
      if (state.status.state === 'online') {
        quiet(catchUpWithComputer());
        quiet(catchUpWithCenter());
      }
      syncKeepAlive();
    }
  });

  useNotificationPrefs.subscribe((state, previous) => {
    if (state.enabled !== previous.enabled && !state.enabled) {
      for (const sessionId of [...had.keys()]) quiet(dismiss(sessionId));
      quiet(takeBackSent());
      useAlertBanner.getState().hide();
    }
    if (state.enabled !== previous.enabled || state.background !== previous.background) quiet(refreshNotificationPermission());
  });

  onFront((front) => {
    if (!front) return;
    const { viewing } = useConnection.getState();
    if (viewing) takeBack(viewing);
    // The permission may have changed in Android's settings.
    quiet(refreshNotificationPermission());
  });

  ready = setUpNotifications().catch(() => {});
  quiet(refreshNotificationPermission());
}
