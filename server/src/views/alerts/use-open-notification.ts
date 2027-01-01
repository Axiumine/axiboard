// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Enter on a notification: it is read, and what it is about opens, as a click does on the desktop.
import { isList } from '@axiboard/shared/is-record';
import type { UserNotification } from '@axiboard/shared/notifications-model';
import { liveFromStates } from '@axiboard/shared/session-rows';
import type { Link } from '../../link/link';
import { useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { notificationPlace, notificationText } from './notifications-model';

const GONE = 'Its session is not in Axiboard any more.';

async function isRunning(link: Link, sessionId: string): Promise<boolean> {
  const states = await link.request('get-session-states');
  const state = liveFromStates(isList(states) ? states : [])[sessionId];
  return !!state && !state.exited;
}

export function useOpenNotification(): (item: UserNotification) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  return async (item) => {
    await attempt(dialogs, async () => {
      // The engine marks it read, and says whether what it is about is still there.
      const { opened } = await link.computer('open-notification', item.id);
      const place = notificationPlace(item, await isRunning(link, item.sessionId));
      if (!place) dialogs.notice(notificationText(item));
      else if (!opened) dialogs.notice(GONE, 'error');
      else navigation.open(place.view, place.target);
    });
  };
}
