// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

import { useAlertBanner } from '@/notifications/banner';
import { readShown } from '@/notifications/center';
import { useConnection } from '@/store/connection';
import { notificationClicked } from './shims/notifications';
import { shell } from './shell';

/**
 * Does what Axiboard Remote's menu, a pairing link, a click on a notification
 * or the computer waking up ask. In the root layout, after the screens: it
 * navigates once they are there.
 */
export function ShellCommands() {
  useEffect(() => shell?.onCommand((command) => {
    if (command.type === 'open-path') router.navigate(command.path as Href);
    else if (command.type === 'push') router.push(command.path as Href);
    else if (command.type === 'notification') notificationClicked(command.data);
    else if (command.type === 'notification-failed') {
      const alert = readShown(command.data);
      if (alert) useAlertBanner.getState().show(alert);
    }
    else if (command.type === 'back') { if (router.canGoBack()) router.back(); }
    else if (command.type === 'resumed') useConnection.getState().checkConnection();
  }), []);
  return null;
}
