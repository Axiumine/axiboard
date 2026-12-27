// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, jest, test } from '@jest/globals';
import { Alert } from 'react-native';

import { useReloadHolds } from '@/app-theme/holds';
import { forgetComputer, switchComputer } from '../switch-computer';

const mockRouter = { canDismiss: jest.fn(() => true), dismissAll: jest.fn(), replace: jest.fn() };
let mockTransfer = false;
let mockNoteClosed = true;
let mockOverviewsLeft = true;
const mockStore: any = { desktop: { deviceId: 'a' }, switchTo: jest.fn(async () => {}), forget: jest.fn(async () => {}) };

jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
}));
jest.mock('@/files/download', () => ({ transferRunning: () => mockTransfer }));
jest.mock('@/notes/panel', () => ({ closeNote: async () => mockNoteClosed }));
jest.mock('@/overview/edit/leave', () => ({ leaveOverviews: async () => mockOverviewsLeft }));
const mockCancel = jest.fn();
jest.mock('@/dictation/dictation', () => ({ cancelDictation: () => mockCancel() }));
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => mockStore } }));

/** Answers the next alert with its button `text`. */
const answer = (text: string) =>
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((b) => b.text === text)?.onPress?.();
  });

beforeEach(() => {
  jest.restoreAllMocks();
  for (const fn of [mockRouter.dismissAll, mockRouter.replace, mockStore.switchTo, mockStore.forget]) fn.mockClear();
  mockRouter.canDismiss.mockReturnValue(true);
  mockTransfer = false;
  mockNoteClosed = true;
  mockOverviewsLeft = true;
  mockStore.desktop = { deviceId: 'a' };
  useReloadHolds.setState({ count: 0 });
});

test('the screens of the computer left behind close, then the other is used', async () => {
  expect(await switchComputer('b')).toBe(true);
  expect(mockRouter.dismissAll).toHaveBeenCalled();
  expect(mockStore.switchTo).toHaveBeenCalledWith('b');
});

test('a dictation ends before the other computer is used: it could write in one of its sessions', async () => {
  mockCancel.mockClear();
  mockStore.switchTo.mockImplementationOnce(async () => {
    expect(mockCancel).toHaveBeenCalledTimes(1);
  });
  await switchComputer('b');
  expect(mockStore.switchTo).toHaveBeenCalled();
  await forgetComputer('a');
  expect(mockCancel).toHaveBeenCalledTimes(2);
  mockNoteClosed = false;
  await switchComputer('b');
  expect(mockCancel).toHaveBeenCalledTimes(2);
});

test('not while a file is on its way: its pieces would go to the other computer', async () => {
  const alert = answer('OK');
  mockTransfer = true;
  expect(await switchComputer('b')).toBe(false);
  expect(alert).toHaveBeenCalledWith('A file is on its way', expect.any(String));
  expect(mockStore.switchTo).not.toHaveBeenCalled();
});

test('not when the open note could not be saved and the user stays with it', async () => {
  mockNoteClosed = false;
  expect(await switchComputer('b')).toBe(false);
  expect(mockStore.switchTo).not.toHaveBeenCalled();
});

test('not when the Overview being composed is kept, and nothing else is asked then', async () => {
  const alert = answer('Leave');
  useReloadHolds.setState({ count: 1 });
  mockOverviewsLeft = false;
  expect(await switchComputer('b')).toBe(false);
  expect(await forgetComputer('a')).toBe(false);
  expect(alert).not.toHaveBeenCalled();
  expect(mockStore.switchTo).not.toHaveBeenCalled();
  expect(mockStore.forget).not.toHaveBeenCalled();
});

test('unsaved edits are lost only when the user says so', async () => {
  useReloadHolds.setState({ count: 1 });
  answer('Stay');
  expect(await switchComputer('b')).toBe(false);
  answer('Leave');
  expect(await switchComputer('b')).toBe(true);
  expect(mockStore.switchTo).toHaveBeenCalledTimes(1);
});

test('forgetting another computer asks nothing; the last one leads to pairing', async () => {
  mockTransfer = true;
  expect(await forgetComputer('b')).toBe(true);
  expect(mockStore.forget).toHaveBeenCalledWith('b');
  expect(mockRouter.replace).not.toHaveBeenCalled();
  mockTransfer = false;
  mockStore.forget.mockImplementationOnce(async () => {
    mockStore.desktop = null;
  });
  expect(await forgetComputer('a')).toBe(true);
  expect(mockRouter.replace).toHaveBeenCalledWith('/pair');
});
