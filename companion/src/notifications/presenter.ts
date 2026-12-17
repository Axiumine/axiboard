// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { sentId, sentOf, type CenterAlert } from './center';
import { notificationId, readAlert, sessionOfNotification } from './model';

// The system's side of the notifications (expo-notifications): local ones
// only, posted by the app itself. Nothing goes through a push service.

const CHANNEL = 'sessions';

/** Once, before anything is shown: how a notification looks while the app is open, and its Android channel. */
export async function setUpNotifications(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  // Android 13 asks for the permission only once a channel exists.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Sessions', importance: AndroidImportance.HIGH });
  }
}

/** Whether notifications may be shown; with `ask`, the system's question first, while it still can be asked. */
export async function notificationsAllowed(ask: boolean): Promise<boolean> {
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
  return permission.granted;
}

export async function present(alert: CenterAlert): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier: alert.notificationId === undefined ? notificationId(alert.sessionId) : sentId(alert.notificationId),
    content: { title: alert.title, body: alert.body, data: { ...alert } },
    // At once.
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

export async function dismiss(sessionId: string): Promise<void> {
  await Notifications.dismissNotificationAsync(notificationId(sessionId));
}

export async function dismissSent(id: number): Promise<void> {
  await Notifications.dismissNotificationAsync(sentId(id));
}

/** What agents and devices sent that is still in the system's list, by its number in the computer's notification center. */
export async function shownSent(): Promise<number[]> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  return shown.map(({ request }) => sentOf(request.identifier)).filter((id): id is number => id !== null);
}

/** The session notifications still in the system's list: session → when its alert was raised. */
export async function shownAlerts(): Promise<Map<string, number | undefined>> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  const map = new Map<string, number | undefined>();
  for (const { request } of shown) {
    const sessionId = sessionOfNotification(request.identifier);
    if (sessionId) map.set(sessionId, readAlert(request.content.data)?.at);
  }
  return map;
}
