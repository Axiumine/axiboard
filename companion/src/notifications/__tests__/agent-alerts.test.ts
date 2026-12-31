// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';

import type { UserNotification } from '@axiboard/shared/notifications-model';

import { alertOf, readShown } from '../center';
import { readAlert } from '../model';
import { openAlert, openNotification } from '../queries';

// What an agent's notification, which may be of no session, opens.

let mockMethods: string[] = [];
const mockRequest = jest.fn(async (..._: unknown[]) => ({ counts: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../cache', () => ({ COUNTS: ['counts'], PAGES: 'pages', notificationsChanged: jest.fn() }));
jest.mock('@/store/connection', () => ({
  request: (...args: unknown[]) => mockRequest(...args),
  useCapability: () => true,
  hasCapability: (_status: unknown, method: string) => mockMethods.includes(method),
  useConnection: { getState: () => ({ status: {}, diffs: {} }) },
}));

const item = (over: object = {}) => ({ id: 7, sessionId: '', kind: 'finished', title: 'Trials of Reviewer', body: '2 of 3 passed', session: '', box: 'unread', lastAt: 9, agent: 'a1/trials', ...over }) as unknown as UserNotification;

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  mockRequest.mockClear();
  mockMethods = ['create-agent-profile'];
});

describe("an agent's notification", () => {
  it('keeps the agent from the computer to the system notification and back', () => {
    const alert = alertOf(item());
    expect(alert).toMatchObject({ sessionId: '', notificationId: 7, agent: 'a1/trials' });
    expect(readShown(JSON.parse(JSON.stringify(alert)))).toMatchObject({ sessionId: '', notificationId: 7, agent: 'a1/trials' });
    expect(alertOf(item({ agent: undefined }))).not.toHaveProperty('agent');
    expect(readAlert({ ...alert, agent: 4 })).not.toHaveProperty('agent');
  });

  it('is not read with neither a session nor a number of its own', () => {
    expect(readAlert({ sessionId: '', kind: 'attention', title: 'x' })).toBeNull();
    expect(readAlert({ kind: 'attention', notificationId: 1 })).toBeNull();
  });

  it.each([
    ['its system notification', () => openAlert(alertOf(item()))],
    ['its row of the list', () => openNotification(item())],
  ])('opens what it is about from %s, and is read', (_, open) => {
    open();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'trials' } });
    expect(mockRequest).toHaveBeenCalledWith('move-notifications', [[7], 'read']);
  });

  it('opens the list, not a session with no id, when the agent cannot be opened from here', () => {
    mockMethods = [];
    openAlert(alertOf(item()));
    openAlert(alertOf(item({ agent: undefined })));
    expect(jest.mocked(router.push).mock.calls).toEqual([['/notifications'], ['/notifications']]);
  });

  it('opens its session when the agent cannot be opened and it has one', () => {
    mockMethods = [];
    openAlert(alertOf(item({ sessionId: 's1' })));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
  });
});
