// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';
import { AppState } from 'react-native';

import * as keepAlive from '../../../modules/axiboard-keepalive';
import { startNotifications } from '../controller';
import * as presenter from '../presenter';

// The controller against a connection, a system and a service of the test's own.

let mockHear: (event: string, args: any[]) => void = () => {};
let mockState: any = { desktop: null, status: { state: 'closed' }, viewing: null };
const mockSubscribers: ((state: any, previous: any) => void)[] = [];
const mockRequest = jest.fn<(method: string) => Promise<any>>();
let mockPrefs: any;

jest.mock('@/remote/random', () => ({}));
jest.mock('@/remote/query', () => ({ queryClient: { getQueryData: () => [] } }));
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs ?? {},
  savePrefs: (patch: object) => {
    mockPrefs = { ...mockPrefs, ...patch };
  },
}));
jest.mock('@/store/connection', () => ({
  onDesktopEvent: (listener: any) => {
    mockHear = listener;
    return () => {};
  },
  request: (method: string) => mockRequest(method),
  hasCapability: (status: any, method: string) => !!status.hello?.methods.includes(method),
  useConnection: {
    getState: () => mockState,
    subscribe: (listener: any) => {
      mockSubscribers.push(listener);
      return () => {};
    },
  },
}));
jest.mock('../presenter', () => ({
  setUpNotifications: jest.fn(async () => {}),
  notificationsAllowed: jest.fn(async () => true),
  present: jest.fn(async () => {}),
  dismiss: jest.fn(async () => {}),
  shownAlerts: jest.fn(async () => new Map()),
  dismissSent: jest.fn(async () => {}),
  shownSent: jest.fn(async () => []),
}));
jest.mock('../../../modules/axiboard-keepalive', () => ({
  keepAliveAvailable: true,
  registerKeepAliveWork: jest.fn(),
  startKeepAlive: jest.fn(() => true),
  stopKeepAlive: jest.fn(),
  updateKeepAlive: jest.fn(),
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
function change(patch: object) {
  const previous = mockState;
  mockState = { ...mockState, ...patch };
  for (const listener of mockSubscribers) listener(mockState, previous);
}
const online = { state: 'online', hello: { methods: ['get-session-alerts'] } };
const alert = { sessionId: 's1', kind: 'finished' as const, title: 'Fix', body: 'Finished', at: 1 };

describe("the phone's notifications", () => {
  it("follow the computer's alerts and hold the connection", async () => {
    Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => 'active' });
    mockRequest.mockResolvedValue([]);
    startNotifications();
    change({ desktop: { deviceId: 'd', name: 'Studio' } });
    await settle();
    expect(keepAlive.startKeepAlive).toHaveBeenCalledWith('Connecting to Studio…');
    change({ status: online });
    await settle();
    expect(keepAlive.updateKeepAlive).toHaveBeenCalledWith('Connected to Studio');

    mockHear('session-alert', [alert]);
    expect(presenter.present).toHaveBeenCalledWith(alert);
    // The events behind the alert are the computer's business.
    mockHear('terminal-notification', ['s2', 'needs you', 'attention']);
    expect(presenter.present).toHaveBeenCalledTimes(1);
    mockHear('session-alert-cleared', ['s1']);
    expect(presenter.dismiss).toHaveBeenCalledWith('s1');

    // The session on the screen gets none.
    change({ viewing: 's3' });
    mockHear('session-alert', [{ ...alert, sessionId: 's3' }]);
    expect(presenter.present).toHaveBeenCalledTimes(1);

    change({ desktop: null, status: { state: 'closed' }, viewing: null });
    await settle();
    expect(keepAlive.stopKeepAlive).toHaveBeenCalled();
  });

  it('what an agent sent stays beside its session, until it is read anywhere', async () => {
    const present = jest.mocked(presenter.present);
    const unread = (...ids: number[]) => ({ items: ids.map((id) => ({ id, sessionId: 's1', kind: 'agent', title: `N${id}`, body: '', session: 'Fix', lastAt: id })) });
    const center = { state: 'online', hello: { methods: ['get-session-alerts', 'get-notifications'] } };
    let there = unread(4);
    mockRequest.mockImplementation(async (method) => (method === 'get-notifications' ? there : []));
    change({ desktop: { deviceId: 'd', name: 'Studio' }, viewing: null });
    change({ status: center });
    await settle();
    present.mockClear();

    // The phone meets this computer for the first time: what is there already is no news.
    expect(mockPrefs.lastNotification).toEqual({ d: 4 });
    const sent = { ...alert, kind: 'attention' as const, title: 'Tests pass', at: 5, notificationId: 5 };
    mockHear('session-alert', [sent]);
    expect(present).toHaveBeenCalledWith(sent);
    expect(mockPrefs.lastNotification).toEqual({ d: 5 });

    // The session going on to work takes back its own alert, not this one.
    jest.mocked(presenter.dismiss).mockClear();
    mockHear('session-alert-cleared', ['s1']);
    expect(presenter.dismissSent).not.toHaveBeenCalled();

    jest.mocked(presenter.shownSent).mockResolvedValue([4, 5]);
    there = unread(4);
    mockHear('notifications-changed', [{ unread: 1, read: 1, archived: 0 }]);
    await settle();
    expect(jest.mocked(presenter.dismissSent).mock.calls).toEqual([[5]]);

    // Sent while the phone was away, with the app in the background.
    jest.mocked(presenter.shownSent).mockResolvedValue([]);
    change({ status: { state: 'offline' } });
    Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => 'background' });
    there = unread(7, 6, 4);
    present.mockClear();
    change({ status: center });
    await settle();
    expect(present.mock.calls.map(([one]) => one.notificationId)).toEqual([6, 7]);
    expect(mockPrefs.lastNotification).toEqual({ d: 7 });

    // Another computer in use: nothing of this one stays.
    jest.mocked(presenter.dismissSent).mockClear();
    jest.mocked(presenter.shownSent).mockResolvedValue([6, 7]);
    change({ desktop: null, status: { state: 'closed' } });
    await settle();
    expect(jest.mocked(presenter.dismissSent).mock.calls).toEqual([[6], [7]]);
  });

  it('what another device sent is shown at once, and is taken back when it is read', async () => {
    const present = jest.mocked(presenter.present);
    const sent = { id: 9, sessionId: '', kind: 'sent', title: 'From Studio', body: 'Look', session: 'From Studio', lastAt: 9 };
    mockRequest.mockImplementation(async (method) => (method === 'get-notifications' ? { items: [] } : []));
    change({ desktop: { deviceId: 'd', name: 'Studio' } });
    change({ status: { state: 'online', hello: { methods: ['get-session-alerts', 'get-notifications', 'send-notification'] } } });
    await settle();
    present.mockClear();
    mockHear('notification-sent', [sent]);
    mockHear('notification-sent', ['not one']);
    expect(present.mock.calls.map(([one]) => [one.title, one.body, one.notificationId, one.sent])).toEqual([['From Studio', 'Look', 9, sent]]);
    expect(mockPrefs.lastNotification).toEqual({ d: 9 });
    jest.mocked(presenter.dismissSent).mockClear();
    jest.mocked(presenter.shownSent).mockResolvedValue([9]);
    mockHear('notifications-changed', [{ unread: 0, read: 0, archived: 0 }]);
    await settle();
    expect(jest.mocked(presenter.dismissSent).mock.calls).toEqual([[9]]);
  });
});
