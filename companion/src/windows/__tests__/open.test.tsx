// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useNewUntitled } from '@/files/open-untitled';
import { InWindow } from '../in-window';
import { openWindow, useBesideSidebar, useCanOpenWindows } from '../open';
import { useSessionPopOut } from '../SessionPopOut';

// Where there are windows: on a computer, on DeX however narrow the app is, beside the sidebar of a tablet; never on a phone.

const mockAt = { onComputer: false, twoPanes: false, isDuo: false, isOnDesktop: false };
const mockOpen = jest.fn<(window: string, title: string) => boolean>(() => true);
const mockPush = jest.fn<(href: unknown) => void>();
jest.mock('../../../modules/axiboard-window', () => ({ windowsAvailable: true, isOnDesktop: () => mockAt.isOnDesktop, openNativeWindow: (window: string, title: string) => mockOpen(window, title) }));
jest.mock('@/layout/hinge', () => ({ useTwoPanes: () => mockAt.twoPanes, hasSidebar: () => !mockAt.isDuo }));
jest.mock('@/layout/size', () => ({ useWindowWidth: () => 400 }));
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockAt?.onComputer ?? false;
  },
}));
jest.mock('@/sessions/titles', () => ({ titleOf: () => 'Fix the build' }));
jest.mock('expo-router', () => ({ router: { push: (href: unknown) => mockPush(href) } }));
jest.mock('@/files/untitled', () => ({ newUntitledHref: () => ({ pathname: '/untitled', params: { id: 'u1' } }) }));

/** What a hook answers, in a window of its own or in the main one. */
async function read<T>(use: () => T, isInWindow = false): Promise<T> {
  let value: T;
  function Reader() {
    value = use();
    return null;
  }
  await act(async () =>
    createRoot().render(
      <InWindow.Provider value={isInWindow}>
        <Reader />
      </InWindow.Provider>,
    ),
  );
  return value!;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOpen.mockReturnValue(true);
  Object.assign(mockAt, { onComputer: false, twoPanes: false, isDuo: false, isOnDesktop: false });
});

it.each([
  ['a phone', {}, [false, false]],
  ['a computer', { onComputer: true }, [true, true]],
  ['a narrow window on DeX', { isOnDesktop: true }, [false, true]],
  ['a wide window on DeX', { isOnDesktop: true, twoPanes: true }, [true, true]],
  ['a tablet beside its sidebar', { twoPanes: true }, [true, true]],
  ['a Duo', { twoPanes: true, isDuo: true }, [false, false]],
])('on %s: beside a sidebar, and with windows', async (_where, is, answers) => {
  Object.assign(mockAt, is);
  expect([await read(useBesideSidebar), await read(useCanOpenWindows)]).toEqual(answers);
});

it('opens a window with what it shows and its title', () => {
  expect(openWindow({ kind: 'session-map' })).toBe(true);
  expect(mockOpen).toHaveBeenCalledWith('{"kind":"session-map"}', 'Session map');
});

describe('the button of a session', () => {
  it('opens it in a window, where there are windows and it is not in one', async () => {
    expect(await read(() => useSessionPopOut('s1'))).toBeNull();
    mockAt.isOnDesktop = true;
    expect(await read(() => useSessionPopOut(undefined))).toBeNull();
    expect(await read(() => useSessionPopOut('s1'), true)).toBeNull();
    (await read(() => useSessionPopOut('s1')))!();
    expect(mockOpen).toHaveBeenCalledWith('{"kind":"session","sessionId":"s1"}', 'Fix the build');
  });
});

it('opens a new file with no name in a window where there are windows, else on its screen', async () => {
  (await read(useNewUntitled))();
  expect([mockPush.mock.calls.length, mockOpen.mock.calls.length]).toEqual([1, 0]);
  mockAt.isOnDesktop = true;
  (await read(useNewUntitled))();
  expect(mockOpen).toHaveBeenCalledWith('{"kind":"untitled","params":{"id":"u1"}}', 'Untitled');
  mockOpen.mockReturnValue(false);
  (await read(useNewUntitled))();
  expect(mockPush).toHaveBeenCalledTimes(2);
});
