// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { readAlert } from './model';
import { readNotification } from './queries';

/** A tap on a session's notification opens the session, or the change it asks you to review. */
export function NotificationTaps() {
  // Also the tap that started the app.
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const alert = readAlert(response.notification.request.content.data);
    if (!alert) return;
    Notifications.clearLastNotificationResponse();
    if (alert.notificationId !== undefined) readNotification(alert.notificationId);
    if (alert.diffId) router.push({ pathname: '/ide-diff', params: { diffId: alert.diffId } });
    else router.push({ pathname: '/session/[id]', params: { id: alert.sessionId } });
  }, [response]);
  return null;
}
