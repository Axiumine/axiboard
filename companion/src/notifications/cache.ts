// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { NotificationCounts } from '@axiboard/shared/notifications-model';

import { queryClient } from '@/remote/query';

// Where the app keeps what it read of the computer's notification center
// (queries.ts), apart from the connection, which tells it of each change.

export const PAGES = 'notifications';
export const COUNTS = ['notification-counts'];

/** The computer said how many there are now: the lists in sight are read again. */
export function notificationsChanged(counts: NotificationCounts): void {
  queryClient.setQueryData(COUNTS, counts);
  queryClient.invalidateQueries({ queryKey: [PAGES] });
}
