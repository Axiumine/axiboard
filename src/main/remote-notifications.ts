// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre for a paired phone: which of its channels a phone may
// call (notification-center.ts does them), and the event it hears when something
// in it changes. Opening one is the phone's own: it shows the session on its
// screen, so 'open-notification' stays the desktop's.
//
// A phone says with a last parameter, `own`, that it knows what another device
// sends it ('sent', remote-sent.ts). An app from before Send does not: it is
// never sent any, and never shown one.

import { fieldsOf, isList } from '../common/unknown-values';
import { isBox } from '../../shared/src/notifications-model';
import type { NotificationBox, NotificationChange, NotificationPage } from '../../shared/src/notifications-model';
import type { NotificationCenterLike, PageStart } from './notification-center-types';
import { allow, allowEvent } from './remote-api';
import type { RemoteDevice } from './remote-auth';

/** More ids than a page of a box has. */
const MAX_IDS = 500;

const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isIds = (v: unknown): boolean => isList(v) && v.length <= MAX_IDS && v.every(isCount);
const isStart = (v: unknown): boolean => v === undefined || v === null
  || (typeof v === 'object' && Object.keys(v).length === 2 && isCount(fieldsOf(v).lastAt) && isCount(fieldsOf(v).id));
const isOwn = (v: unknown): boolean => v === undefined || v === null || typeof v === 'boolean';

allow('get-notifications', [isBox, isStart, isOwn], { local: true });
allow('move-notifications', [isIds, isBox], { local: true });
allow('move-all-notifications', [isBox, isBox, isCount, isOwn], { local: true });
allow('delete-notifications', [isIds], { local: true });
allow('delete-all-notifications', [isBox, isCount, isOwn], { local: true });
allowEvent('notifications-changed');

interface Caller { device: RemoteDevice }
type Own = boolean | null | undefined;

export interface PhoneNotificationsDeps {
  center: () => NotificationCenterLike;
  /** This device's app knows what others send it. */
  takesSent: (deviceId: string) => void;
}

/** The methods as a phone calls them, by name: each sees and changes what that phone shows. */
export function phoneNotifications({ center, takesSent }: PhoneNotificationsDeps) {
  const deviceOf = ({ device }: Caller, own: Own): string | null => (own ? device.id : null);
  return {
    'get-notifications': (client: Caller, box: NotificationBox, before?: PageStart | null, own?: Own): NotificationPage => {
      if (own && !client.device.takesSent) {
        client.device.takesSent = true;
        takesSent(client.device.id);
      }
      return center().page(box, before, deviceOf(client, own));
    },
    'move-notifications': (client: Caller, ids: number[], to: NotificationBox): NotificationChange => center().move(ids, to, client.device.id),
    'move-all-notifications': (client: Caller, from: NotificationBox, to: NotificationBox, ...[upTo, own]: [upTo: number, own?: Own]): NotificationChange => (
      center().moveAll(from, to, upTo, deviceOf(client, own))),
    'delete-notifications': (client: Caller, ids: number[]): NotificationChange => center().remove(ids, client.device.id),
    'delete-all-notifications': (client: Caller, box: NotificationBox, upTo: number, own?: Own): NotificationChange => center().removeAll(box, upTo, deviceOf(client, own)),
  };
}
