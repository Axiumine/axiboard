// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';

import type { UserNotification } from '@axiboard/shared/notifications-model';

import { alertOf } from '../center';
import { useCenterDialogs } from '../dialogs';
import { ownToo, unreadPage } from '../own';
import { actOnAll, openAlert, openNotification } from '../queries';

// What opens what, and what this device asks of a computer that knows Send or not.

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<any>>();
let mockMethods: string[] = [];

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../cache', () => ({ COUNTS: ['counts'], PAGES: 'pages', notificationsChanged: jest.fn() }));
jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
  hasCapability: (_status: unknown, method: string) => mockMethods.includes(method),
  useConnection: { getState: () => ({ status: {}, diffs: {} }) },
}));

const sent: UserNotification = {
  id: 7,
  sessionId: '',
  kind: 'sent',
  title: 'From Studio',
  body: 'Look',
  session: 'From Studio',
  project: null,
  count: 1,
  box: 'unread',
  createdAt: 1,
  lastAt: 1,
  files: [{ id: 'f1', name: 'a.pdf', size: 5 }],
};

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ counts: { unread: 0, read: 0, archived: 0 } });
  mockMethods = ['send-notification'];
  useCenterDialogs.setState({ shown: null });
});

describe('what another device sent', () => {
  it('opens in its dialog, and is read on the computer', () => {
    openNotification(sent);
    expect(useCenterDialogs.getState().shown).toEqual({ kind: 'sent', item: sent });
    expect(mockRequest).toHaveBeenCalledWith('move-notifications', [[7], 'read']);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens from its system notification too, without asking the computer for it', () => {
    openAlert(alertOf(sent));
    expect(useCenterDialogs.getState().shown).toEqual({ kind: 'sent', item: sent });
    expect(mockRequest.mock.calls).toEqual([['move-notifications', [[7], 'read']]]);
  });
});

describe("a session's notification", () => {
  it('opens the session, or the change it asks to review', () => {
    openAlert({ sessionId: 's1', kind: 'finished', title: 'Fix', body: '' });
    openAlert({ sessionId: 's1', kind: 'attention', title: 'Fix', body: '', diffId: 'd1' });
    expect(jest.mocked(router.push).mock.calls).toEqual([[{ pathname: '/session/[id]', params: { id: 's1' } }], [{ pathname: '/ide-diff', params: { diffId: 'd1' } }]]);
    expect(mockRequest).not.toHaveBeenCalled();
    expect(useCenterDialogs.getState().shown).toBeNull();
  });
});

describe('the question of an app outside Axiboard, or of the voice', () => {
  it.each(['client:c1', 'user:voice'])('opens the questions: there is no session (%s)', (sessionId) => {
    openAlert({ sessionId, kind: 'attention', title: 'Claude web', body: '' });
    expect(jest.mocked(router.push).mock.calls).toEqual([['/confirmations']]);
  });
});

describe('the boxes of this device', () => {
  it('have what was sent to it, with a computer that knows Send', async () => {
    expect(ownToo()).toEqual([true]);
    await unreadPage();
    await actOnAll({ to: 'read', label: '' }, 'unread', 9);
    await actOnAll({ to: 'deleted', label: '' }, 'read', 9);
    expect(mockRequest.mock.calls).toEqual([
      ['get-notifications', ['unread', null, true]],
      ['move-all-notifications', ['unread', 'read', 9, true]],
      ['delete-all-notifications', ['read', 9, true]],
    ]);
  });

  it('are asked for as before with an older one, which refuses what it does not know', async () => {
    mockMethods = ['get-notifications'];
    await unreadPage();
    await actOnAll({ to: 'read', label: '' }, 'unread', 9);
    expect(mockRequest.mock.calls).toEqual([
      ['get-notifications', ['unread']],
      ['move-all-notifications', ['unread', 'read', 9]],
    ]);
  });
});
