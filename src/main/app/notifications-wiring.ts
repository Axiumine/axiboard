// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center (notification-center.ts) and Send (sent-center.ts),
// put together from what main.ts has: the database, the paired devices and
// their connections, the system's dialogs. Registers what the windows ask of
// them, and gives back what a phone may call and what an agent sends with. The
// center itself is made with the sessions' alerts (session-alert-wiring.ts),
// which need each other.

import type Database from 'better-sqlite3';
import type { UserNotification } from '../../../shared/src/notifications-model';
import { DESKTOP } from '../../../shared/src/send-model';
import { registerSent, type SentIpcDeps } from '../ipc/sent';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DeviceSends } from '../manage/device-tools';
import { NotificationCenter, NotificationStore, registerNotifications } from '../notification-center';
import type { NotificationCenterDeps, NotificationCenterLike } from '../notification-center-types';
import type { createRemoteAuth } from '../remote-auth';
import { phoneNotifications } from '../remote-notifications';
import { phoneSent } from '../remote-sent';
import type { createRemoteServer } from '../remote-server';
import { SentCenter } from '../sent-center';
import { SentFiles } from '../sent-files';

export interface NotificationsWiringDeps extends Pick<SentIpcDeps, 'dialog' | 'BrowserWindow' | 'downloads'> {
  db: Database.Database;
  /** Where the files that are sent wait. */
  sentDir: string;
  desktopName: string;
  /** Made after this is: read when a phone or a window asks. */
  remote: () => {
    auth: Pick<ReturnType<typeof createRemoteAuth>, 'devices' | 'changeDevice'>;
    server: Pick<ReturnType<typeof createRemoteServer>, 'status' | 'sendTo'>;
  };
}

export function createNotifications(ipcMain: IpcMainLike, { db, sentDir, desktopName, remote, ...page }: NotificationsWiringDeps) {
  const files = new SentFiles({ db, dir: sentDir });
  const store = new NotificationStore(db, files);
  let made: NotificationCenterLike | null = null;
  const center = (): NotificationCenterLike => {
    if (!made) throw new Error('The notification center is not ready yet');
    return made;
  };
  const sent = new SentCenter({
    files,
    desktopName,
    center,
    devices: () => remote().auth.devices(),
    online: () =>
      remote()
        .server.status()
        .clients.map((client) => client.id),
    tell: (device: string, notification: UserNotification) => {
      remote().server.sendTo(device, 'notification-sent', [notification]);
    },
  });
  registerNotifications(ipcMain, center);
  registerSent(ipcMain, { sent, files, ...page });
  const agentSends: DeviceSends = { targets: () => sent.targets(DESKTOP), send: (callerId, outgoing) => sent.sendFromAgent(callerId, outgoing) };
  return {
    agentSends,
    createCenter: (deps: Omit<NotificationCenterDeps, 'store'>): NotificationCenterLike => {
      made = new NotificationCenter({ ...deps, store });
      return made;
    },
    phoneMethods: {
      ...phoneNotifications({
        center,
        takesSent: (device) => {
          remote().auth.changeDevice(device, { takesSent: true });
        },
      }),
      ...phoneSent({ sent, files }),
    },
  };
}
