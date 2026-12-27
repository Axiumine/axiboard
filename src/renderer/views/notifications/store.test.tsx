// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the notification center's store does when its box has nothing in it, or
// changes while an answer is on its way (NotificationCenter.test.tsx has the rest).
import { beforeEach, expect, test, vi } from 'vitest';
import type { NotificationPage, UserNotification } from '../../../../shared/src/notifications-model';
import { NotificationsStore } from './store';
import { partly } from '../../../../testing/stand-in';

const NOTHING: NotificationPage = { items: [], counts: { unread: 0, read: 0, archived: 0 }, more: false };
const one = partly<UserNotification>({ id: 1, lastAt: 5 });
const api = {
  getNotifications: vi.fn(() => Promise.resolve(NOTHING)),
  moveAllNotifications: vi.fn(),
  onNotificationsChanged: () => () => undefined,
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(window, { api: api });
});

test('with nothing in the box there is nothing older to show and nothing to move', async () => {
  const store = new NotificationsStore();
  await store.showMore();
  await store.actOnAll({ to: 'read', label: '' });
  store.start();
  await vi.waitFor(() => {
    expect(store.state.get().items).toEqual([]);
  });
  await store.showMore();
  await store.actOnAll({ to: 'deleted', label: '' });
  expect(api.getNotifications).toHaveBeenCalledTimes(1);
  expect(api.moveAllNotifications).not.toHaveBeenCalled();
  expect(store.state.get().question).toBeNull();
});

test('older ones that arrive after the box was changed are dropped', async () => {
  api.getNotifications.mockResolvedValueOnce({ ...NOTHING, items: [one], more: true });
  const store = new NotificationsStore();
  store.start();
  await vi.waitFor(() => {
    expect(store.state.get().items).toEqual([one]);
  });
  const older = store.showMore();
  store.show('read');
  await older;
  await vi.waitFor(() => {
    expect(store.state.get()).toMatchObject({ box: 'read', items: [] });
  });
});
