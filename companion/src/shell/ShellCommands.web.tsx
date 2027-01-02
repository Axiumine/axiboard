// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

import { putHandoffs } from '@/agents/handoff';
import { useAlertBanner } from '@/notifications/banner';
import { readShown } from '@/notifications/center';
import { leaveFiles } from '@/files/drafts/open-files';
import { leaveOverviews } from '@/overview/edit/leave';
import { useSidebar } from '@/layout/sidebar';
import { useConnection } from '@/store/connection';
import { parseWindowSpec } from '@/windows/window-spec';
import { notificationClicked } from './shims/notifications';
import { shell } from './shell';

/** An Overview that is composed, or a file with text typed in it, and not saved held the closing of this window, the main one: the user says what to do with it. Those of their own answer in windows/run-own-window.web.ts. */
async function answerClose(): Promise<void> {
  const goes = await leaveOverviews()
    .then((isLeft) => isLeft && leaveFiles())
    .catch(() => false);
  // Once the page is drawn without the edit, which held it.
  setTimeout(() => shell?.windows.answerClose(goes), 0);
}

/**
 * Does what Axiboard Remote's menu, a pairing link, a click on a notification
 * or the computer waking up ask. In the root layout, after the screens: it
 * navigates once they are there.
 */
export function ShellCommands() {
  useEffect(
    () =>
      shell?.onCommand((command) => {
        if (command.type === 'open-path') router.navigate(command.path as Href);
        else if (command.type === 'push') {
          if (command.carried) putHandoffs(JSON.parse(command.carried));
          router.push(command.path as Href);
        } else if (command.type === 'notification') notificationClicked(command.data);
        else if (command.type === 'notification-failed') {
          const alert = readShown(command.data);
          if (alert) useAlertBanner.getState().show(alert);
        } else if (command.type === 'window-closed') {
          if (parseWindowSpec(command.spec)?.kind === 'sidebar') useSidebar.getState().setDetached(false);
        } else if (command.type === 'back') {
          if (router.canGoBack()) router.back();
        } else if (command.type === 'close') void answerClose();
        else if (command.type === 'resumed') useConnection.getState().checkConnection();
      }),
    [],
  );
  return null;
}
