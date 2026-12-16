// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre for a paired phone: which of its channels a phone may
// call (notification-center.ts has the handlers), and the event it hears when
// something in it changes. Opening one is the phone's own: it shows the session
// on its screen, so 'open-notification' stays the desktop's.

import { isBox } from '../../shared/src/notifications-model';
import { allow, allowEvent } from './remote-api';

/** More ids than a page of a box has. */
const MAX_IDS = 500;

const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
const isIds = (v: unknown): boolean => Array.isArray(v) && v.length <= MAX_IDS && v.every(isCount);
const isStart = (v: unknown): boolean => v === undefined || v === null
  || (typeof v === 'object' && Object.keys(v).length === 2 && isCount((v as { lastAt?: unknown }).lastAt) && isCount((v as { id?: unknown }).id));

allow('get-notifications', [isBox, isStart]);
allow('move-notifications', [isIds, isBox]);
allow('move-all-notifications', [isBox, isBox, isCount]);
allow('delete-notifications', [isIds]);
allow('delete-all-notifications', [isBox, isCount]);
allowEvent('notifications-changed');
