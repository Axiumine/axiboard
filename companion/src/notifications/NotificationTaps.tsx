// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { readShown } from './center';
import { openAlert } from './queries';

/** A tap on a session's notification opens the session, or the change it asks you to review; on what another device sent, that. */
export function NotificationTaps() {
  // Also the tap that started the app.
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const alert = readShown(response.notification.request.content.data);
    if (!alert) return;
    Notifications.clearLastNotificationResponse();
    openAlert(alert);
  }, [response]);
  return null;
}
