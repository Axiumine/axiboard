// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AppRegistry } from 'react-native';
import { createRoot } from 'test-renderer';

import { useReloadHolds } from '@/app-theme/holds';
import { hearAlerts } from '@/overview/testing/page';
import { runOwnWindow } from '@/windows/run-own-window.web';
import { ShellCommands } from '../ShellCommands.web';

// What the page of a window of Axiboard Remote answers when it is asked to close: the main one, and one of its own.

type Command = (command: { type: string }) => void;
let mockCommand: Command = () => {};
const mockAnswer = jest.fn<(goes: boolean) => void>();
const mockLeave = jest.fn<() => Promise<boolean>>();
const mockNote = jest.fn<() => Promise<boolean>>();

jest.mock('../shell', () => {
  const shell = {
    onCommand: (heard: Command) => {
      mockCommand = heard;
      return () => {};
    },
    windows: { answerClose: (goes: boolean) => mockAnswer(goes), openInMain: () => {} },
  };
  return { shell, needShell: () => shell };
});
jest.mock('@/shell/windows.web', () => ({ onTold: () => () => {} }));
jest.mock('@/overview/edit/leave', () => ({ leaveOverviews: () => mockLeave() }));
jest.mock('@/notes/panel', () => ({ settleNote: () => mockNote() }));
jest.mock('@/files/download', () => ({ transferRunning: () => false }));
jest.mock('@/notifications/banner', () => ({ useAlertBanner: () => null }));
jest.mock('@/notifications/center', () => ({ readShown: () => null }));
jest.mock('../shims/notifications', () => ({ notificationClicked: () => {} }));
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => ({ init: async () => {}, checkConnection: () => {} }) } }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('expo-router/build/link/href', () => ({ resolveHref: (href: unknown) => href }));

const start = {
  main: () =>
    act(async () => {
      createRoot().render(<ShellCommands />);
    }),
  own: async () => {
    runOwnWindow('{}');
  },
};
/** It is asked, and so much time goes by. */
const close = async (ms = 1000) => {
  mockCommand({ type: 'close' });
  await jest.advanceTimersByTimeAsync(ms);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AppRegistry, 'runApplication').mockImplementation(() => {});
  Object.assign(globalThis, { document: { getElementById: () => null } });
  mockAnswer.mockReset();
  mockLeave.mockReset().mockResolvedValue(true);
  mockNote.mockReset().mockResolvedValue(true);
  useReloadHolds.setState({ count: 0 });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'document');
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe.each(['main', 'own'] as const)('the page of the %s window, asked to close', (which) => {
  beforeEach(() => start[which]());

  it.each([
    [true, 'left'],
    [false, 'kept'],
  ])('answers %s when the Overview being composed is %s', async (goes) => {
    mockLeave.mockResolvedValue(goes);
    await close();
    expect(mockAnswer.mock.calls).toEqual([[goes]]);
  });

  it('answers only once the user said what becomes of it', async () => {
    let say: (goes: boolean) => void = () => {};
    mockLeave.mockReturnValue(
      new Promise((resolve) => {
        say = resolve;
      }),
    );
    await close(60_000);
    expect(mockAnswer).not.toHaveBeenCalled();
    say(true);
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockAnswer.mock.calls).toEqual([[true]]);
  });
});

describe('the main window', () => {
  beforeEach(start.main);

  it('answers after the page had the time to be drawn without the edit, which held it', async () => {
    mockCommand({ type: 'close' });
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    expect(mockAnswer).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(0);
    expect(mockAnswer).toHaveBeenCalledWith(true);
  });

  it('stays when what is composed cannot be asked about', async () => {
    mockLeave.mockRejectedValue(new Error('no'));
    await close();
    expect(mockAnswer.mock.calls).toEqual([[false]]);
  });
});

describe('a window of its own', () => {
  beforeEach(start.own);

  it('does not ask about the Overview while its note stays', async () => {
    mockNote.mockResolvedValue(false);
    await close();
    expect(mockLeave).not.toHaveBeenCalled();
    expect(mockAnswer.mock.calls).toEqual([[false]]);
  });

  it.each([
    ['Close', true],
    ['Stay', false],
  ])('asks still about what else is not saved: %s', async (choice, goes) => {
    const alerts = hearAlerts();
    useReloadHolds.setState({ count: 1 });
    await close();
    expect(alerts.texts()).toEqual(['Close this window?: It has edits that were not saved. They are lost when it closes.']);
    alerts.press(choice);
    await jest.advanceTimersByTimeAsync(0);
    expect(mockAnswer.mock.calls).toEqual([[goes]]);
  });
});
