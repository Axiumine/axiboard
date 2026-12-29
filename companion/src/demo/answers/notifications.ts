// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { NotificationBox, NotificationCounts, UserNotification } from '@axiboard/shared/notifications-model';

import type { Answers, DemoContext } from '../types';

// The notification centre of the demo: what is read or archived moves, until the demo is left.

const counts = (all: UserNotification[]): NotificationCounts => ({
  unread: all.filter((n) => n.box === 'unread').length,
  read: all.filter((n) => n.box === 'read').length,
  archived: all.filter((n) => n.box === 'archived').length,
});

/** Takes the ones `wanted` picks to `to`, or away, and says how many each box has now. */
function move({ world, emit }: DemoContext, wanted: (n: UserNotification) => boolean, to: NotificationBox | null) {
  world.notifications = world.notifications.flatMap((n) => {
    if (!wanted(n)) return [n];
    return to ? [{ ...n, box: to }] : [];
  });
  const after = counts(world.notifications);
  emit('notifications-changed', after);
  return { counts: after };
}

export const NOTIFICATIONS: Answers = {
  'get-notifications': ({ world }, [box]) => ({ items: world.notifications.filter((n) => n.box === box), counts: counts(world.notifications), more: false }),
  'move-notifications': (context, [ids, to]) => move(context, (n) => ids.includes(n.id), to),
  'move-all-notifications': (context, [from, to]) => move(context, (n) => n.box === from, to),
  'delete-notifications': (context, [ids]) => move(context, (n) => ids.includes(n.id), null),
  'delete-all-notifications': (context, [box]) => move(context, (n) => n.box === box, null),
};
