// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts in Axiboard Remote, which records the keys: those of the computer, whatever keyboard they are pressed on.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap } from '@/agents/testing/knowledge-actions';
import { ShortcutsTab } from '../ShortcutsTab';

jest.mock('expo-router', () => ({ router: {}, useNavigation: () => ({}), usePreventRemove: () => {} }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/agents/actions/ShortcutField', () => jest.requireActual('@/components/agents/actions/ShortcutField.web'));

const real = { add: window.addEventListener, remove: window.removeEventListener };
let hear: (event: object) => void = () => {};

beforeEach(() => {
  newDesktop();
  window.addEventListener = ((name: string, listener: (event: object) => void) => {
    if (name === 'keydown') hear = listener;
  }) as never;
  window.removeEventListener = (() => {}) as never;
  Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
  desktop.methods.add('get-computer-shortcuts');
  desktop.answers['get-computer-shortcuts'] = () => ({ isMac: true, changes: {} });
  desktop.answers['set-computer-shortcut'] = () => ({ ok: true });
});
afterEach(async () => {
  await unmountAll();
  window.addEventListener = real.add;
  window.removeEventListener = real.remove;
});

const record = async (over: object) => {
  await act(async () => hear({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault: () => {}, stopImmediatePropagation: () => {}, ...over }));
  await settle();
};

it('writes and judges them as those of the computer, and saves the ones that can be', async () => {
  const screen = await show(<ShortcutsTab />);
  expect(shows(screen, '⇧⌘N')).toBe(true);
  await tap(screen, 'Change');
  await record({ key: 'c', code: 'KeyC' });
  expect(shows(screen, '⌘C already does something in the editor, the menus or the system.')).toBe(true);
  expect(asked('set-computer-shortcut')).toEqual([]);
  await tap(screen, 'Change');
  await record({ key: '1', code: 'Digit1' });
  expect(asked('set-computer-shortcut')).toEqual([['new-untitled-file', { keys: 'Cmd+Digit1' }]]);
  expect(shows(screen, '⌘C already does something in the editor, the menus or the system.')).toBe(false);
});
