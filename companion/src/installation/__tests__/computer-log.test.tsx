// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log of the computer: its end, then what was written before it, a piece at a time.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import ComputerLogScreen from '@/app/computer-log';

const mockCopy = jest.fn<(text: string) => Promise<boolean>>(async () => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(() => {
  newDesktop();
  mockCopy.mockClear();
  desktop.methods.add('read-computer-log');
  desktop.answers['read-computer-log'] = ([before]) => (before === undefined ? { text: 'third\n', from: 12 } : { text: 'first\nsecond\n', from: 0 });
});
afterEach(unmountAll);

it('shows the end first, then what is before it, above, until the start', async () => {
  const screen = await show(<ComputerLogScreen />);
  expect(textsOf(screen)).toEqual(['Axiboard on the computer', 'Copy', 'Read again', 'Show what is before', 'third\n']);
  await tap(screen, 'Show what is before');
  expect(textsOf(screen)).toEqual(['Axiboard on the computer', 'Copy', 'Read again', 'first\nsecond\n', 'third\n']);
  expect(asked('read-computer-log')).toEqual([[], [12]]);
  await tap(screen, 'Copy');
  expect(mockCopy).toHaveBeenCalledWith('first\nsecond\nthird\n');
  expect(shows(screen, 'Copied')).toBe(true);
});

it('is read again from its end', async () => {
  const screen = await show(<ComputerLogScreen />);
  desktop.answers['read-computer-log'] = () => ({ text: 'fourth\n', from: 0 });
  await tap(screen, 'Read again');
  expect(shows(screen, 'fourth\n')).toBe(true);
  expect(shows(screen, 'third\n')).toBe(false);
});

it('says when it is empty, and why it was not read', async () => {
  desktop.state.desktop = { deviceId: 'd', name: 'Studio' };
  desktop.answers['read-computer-log'] = () => ({ text: '', from: 0 });
  const empty = await show(<ComputerLogScreen />);
  expect(shows(empty, 'Axiboard on Studio')).toBe(true);
  expect(shows(empty, 'Nothing is written in it yet.')).toBe(true);
  expect(await press(empty, 'Copy')).toBe(false);
  await unmountAll();
  newDesktop();
  desktop.methods.add('read-computer-log');
  desktop.answers['read-computer-log'] = () => Promise.reject(new Error('The connection was lost'));
  expect(shows(await show(<ComputerLogScreen />), 'The connection was lost')).toBe(true);
});
