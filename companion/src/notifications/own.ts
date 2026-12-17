// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { NotificationPage } from '@axiboard/shared/notifications-model';

import { hasCapability, request, useConnection } from '@/store/connection';

// The boxes of the computer's notification center as this device has them: what
// every device shows, and what was sent to this one alone. Asking for the second
// also tells the computer that this app knows what it is, and can be sent some.
// A computer from before Send has none, and refuses a parameter it does not know.

/** What every question about a whole box ends with. */
export const ownToo = (): [own: true] | [] => (hasCapability(useConnection.getState().status, 'send-notification') ? [true] : []);

/** The start of the unread box. */
export const unreadPage = (): Promise<NotificationPage> => {
  const [own] = ownToo();
  return request('get-notifications', own ? ['unread', null, own] : ['unread']);
};
