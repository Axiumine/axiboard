// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useSyncExternalStore } from 'react';

import { shell } from '../shell';

// expo-notifications on a computer, as much of it as the app uses: the
// system's notifications, shown by the shell. Local ones only, as on a phone.

export const DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT';
export enum AndroidImportance {
  DEFAULT = 3,
  HIGH = 4,
}

type Content = { title: string; body: string; data: Record<string, unknown> };
type Request = { identifier: string; content: Content };
type Response = { actionIdentifier: string; notification: { request: Request } };

export function setNotificationHandler(_handler: object) {
  /* the shell shows every one */
}
export async function setNotificationChannelAsync() {
  return null;
}

// Windows, macOS and Linux ask the user themselves, or let each app's be turned off in their settings.
const permission = { granted: !!shell, canAskAgain: false };
export const getPermissionsAsync = async () => permission;
export const requestPermissionsAsync = async () => permission;

export async function scheduleNotificationAsync({ identifier, content }: { identifier: string; content: Content; trigger: unknown }): Promise<string> {
  shell?.notifications.show({ id: identifier, title: content.title, body: content.body, data: content.data });
  return identifier;
}
export async function dismissNotificationAsync(identifier: string): Promise<void> {
  shell?.notifications.dismiss(identifier);
}
export async function getPresentedNotificationsAsync(): Promise<{ request: Request }[]> {
  const shown = (await shell?.notifications.shown()) ?? [];
  return shown.map(({ id, title, body, data }) => ({ request: { identifier: id, content: { title, body, data } } }));
}

// The last notification clicked, until the app has opened what it is about.
let last: Response | null = null;
const listeners = new Set<() => void>();
function setLast(response: Response | null) {
  last = response;
  for (const listener of listeners) listener();
}

/** Told by the shell (shell/commands.ts): a click on a notification. */
export function notificationClicked(data: Record<string, unknown>) {
  setLast({ actionIdentifier: DEFAULT_ACTION_IDENTIFIER, notification: { request: { identifier: '', content: { title: '', body: '', data } } } });
}
export const clearLastNotificationResponse = () => setLast(null);
export function useLastNotificationResponse(): Response | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => last,
  );
}
