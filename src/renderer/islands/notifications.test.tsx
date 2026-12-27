// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// notifications.html's entry: the notification center in the page's root.
import { act } from 'react';
import { expect, test } from 'vitest';

test('the window draws the notification center', async () => {
  Object.assign(window, {
    api: {
      getNotifications: () => Promise.resolve({ items: [], counts: { unread: 0, read: 0, archived: 0 }, more: false }),
      onNotificationsChanged: () => () => undefined,
      getWindowOnTop: () => Promise.resolve(true),
      getSetting: () => Promise.resolve(null),
      onGlobalSettingsChanged: () => undefined,
    },
  });
  document.body.innerHTML = '<div id="notifications-window"></div>';
  await act(async () => {
    await import('./notifications');
  });
  expect(document.querySelector('#notifications-window .notif-empty')?.textContent).toBe('Nothing to read.');
  expect(document.querySelector('#tool-window-pin')?.classList.contains('on')).toBe(true);
});
