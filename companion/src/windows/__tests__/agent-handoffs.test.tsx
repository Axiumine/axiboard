// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';
import { AppRegistry } from 'react-native';
import { createRoot } from 'test-renderer';

import { openAsk, openReview } from '@/agents/routes';
import { clearHandoffs, takeAllHandoffs, takeHandoff } from '@/agents/handoff';
import { ShellCommands } from '@/shell/ShellCommands.web';
import { runOwnWindow } from '@/windows/run-own-window.web';

// A screen a window of Axiboard Remote opens is the main window's: the texts it starts from go with its address.

const mockOpen = jest.fn<(path: unknown, carried?: string) => void>();
const mockPush = jest.fn<(path: unknown) => void>();
let mockCommand: (command: object) => void = () => {};
let mockWaiting: unknown;

jest.mock('@/shell/shell', () => {
  const shell = {
    onCommand: (heard: (command: object) => void) => {
      mockCommand = heard;
      return () => {};
    },
    windows: { openInMain: (path: unknown, carried?: string) => mockOpen(path, carried), answerClose: () => {} },
  };
  return { shell, needShell: () => shell };
});
jest.mock('@/shell/windows.web', () => ({ onTold: () => () => {} }));
jest.mock('@/overview/edit/leave', () => ({ leaveOverviews: async () => true }));
jest.mock('@/notes/panel', () => ({ settleNote: async () => true }));
jest.mock('@/files/download', () => ({ transferRunning: () => false }));
jest.mock('@/notifications/banner', () => ({ useAlertBanner: () => null }));
jest.mock('@/notifications/center', () => ({ readShown: () => null }));
jest.mock('@/shell/shims/notifications', () => ({ notificationClicked: () => {} }));
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => ({ init: async () => {}, checkConnection: () => {} }) } }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('expo-router/build/link/href', () => ({ resolveHref: (href: unknown) => (typeof href === 'string' ? href : JSON.stringify(href)) }));

beforeEach(() => {
  clearHandoffs();
  mockOpen.mockClear();
  mockPush.mockClear();
});

describe('a window of its own', () => {
  beforeEach(() => {
    jest.spyOn(AppRegistry, 'runApplication').mockImplementation(() => {});
    Object.assign(globalThis, { document: { getElementById: () => null } });
    runOwnWindow('{}');
  });

  it('sends the text with the page it opens, and keeps none', () => {
    openAsk({ sessionId: 's1', text: { selection: 'line 3' } });
    expect(mockOpen).toHaveBeenCalledWith(expect.stringContaining('/agents/ask'), JSON.stringify({ ask: { selection: 'line 3' } }));
    expect(takeAllHandoffs()).toEqual({});
  });

  it('sends the address alone when no text waits', () => {
    openReview('s1');
    expect(mockOpen).toHaveBeenCalledWith(expect.stringContaining('/agents/review'), undefined);
  });
});

describe('the main window', () => {
  it('has the text before the screen it was asked to open', async () => {
    Object.assign(router, {
      push: (path: unknown) => {
        mockWaiting = takeHandoff('ask');
        mockPush(path);
      },
    });
    await act(async () => createRoot().render(<ShellCommands />));
    mockCommand({ type: 'push', path: '/agents/ask', carried: JSON.stringify({ ask: { selection: 'line 3' } }) });
    expect(mockPush).toHaveBeenCalledWith('/agents/ask');
    expect(mockWaiting).toEqual({ selection: 'line 3' });
    mockCommand({ type: 'push', path: '/agents' });
    expect(mockWaiting).toBeUndefined();
  });
});
