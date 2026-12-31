// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Linking } from 'react-native';

import { putHandoff, takeHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { goOffline, press, tap, watchAlerts, words } from '@/agents/testing/quality-away';
import { NO_SESSION_CHANGED, WHO_CHANGED } from '@axiboard/shared/agents-quality-checks';
import { ConflictMark } from '../ConflictMark';
import { WhoChangedButton } from '../WhoChangedButton';
import { WhoChangedScreen } from '../WhoChangedScreen';

const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/HeaderButton', () => {
  const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => (
      <Pressable onPress={onPress}>
        <Text>{accessibilityLabel}</Text>
      </Pressable>
    ),
  };
});

const row = (over: object = {}) => ({ sessionId: 's1', title: 'Cart', cli: 'claude', agent: { id: 'a1', name: 'Builder' }, edits: 1, at: '2026-01-01T10:00:00Z', pullRequests: ['https://example.test/pr/1', 'file:///etc/passwd'], canAsk: true, ...over });

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  watchAlerts();
  takeHandoff('whoChanged');
  takeHandoff('ask');
  ['get-file-sessions', 'get-file-conflicts', 'prepare-agent-ask', 'get-agent-profiles'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [{ id: 'a1', name: 'Builder', status: 'active', approved: true }],
    'get-file-sessions': () => [row(), row({ sessionId: 's2', title: 'Old', agent: { id: 'gone', name: 'Gone' }, edits: 3, pullRequests: [] }), row({ sessionId: 's3', title: 'Deleted', agent: null, canAsk: false, pullRequests: [] })],
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = async () => {
  putHandoff('whoChanged', { filePath: '/demo/shop/cart.ts' });
  return show(<WhoChangedScreen />);
};

describe('who changed a file', () => {
  it("lists the sessions, and asks why of the session's own agent while it can start", async () => {
    const screen = await open();
    expect(asked('get-file-sessions')).toEqual([['/demo/shop/cart.ts']]);
    expect(words(screen)).toContain('3 edits');
    expect(await tap(screen, 'Ask why: Deleted')).toBe(false);
    await press(screen, 'Ask why: Cart');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/agents/ask', params: { sessionId: 's1', profileId: 'a1' } });
    expect(takeHandoff('ask')).toEqual({ question: 'Why was cart.ts changed this way?' });
    await press(screen, 'Ask why: Old');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/agents/ask', params: { sessionId: 's2' } });
  });

  it('opens a pull request only when its address is https', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('none'));
    const screen = await open();
    await press(screen, 'file:///etc/passwd');
    expect(openURL).not.toHaveBeenCalled();
    await press(screen, 'https://example.test/pr/1');
    expect(openURL).toHaveBeenCalledWith('https://example.test/pr/1');
  });

  it('offers no question on a computer that cannot take one', async () => {
    desktop.methods.delete('prepare-agent-ask');
    expect(await tap(await open(), 'Ask why: Cart')).toBe(false);
  });

  it('says there is none, or why they are not read', async () => {
    desktop.answers['get-file-sessions'] = () => [];
    expect(words(await open())).toContain(NO_SESSION_CHANGED);
    await unmountAll();
    desktop.answers['get-file-sessions'] = () => ({ error: 'Index off' });
    expect(words(await open())).toContain('Index off');
  });

  it('asks to be opened again when no file was handed over, and reads nothing offline', async () => {
    expect(words(await show(<WhoChangedScreen />))).toContain(`Open a file's menu and choose ${WHO_CHANGED} again.`);
    await unmountAll();
    goOffline();
    expect(words(await open())).toContain('The computer is not connected.');
    expect(asked('get-file-sessions')).toEqual([]);
  });

  it("has a button in the file's header only where the computer can", async () => {
    const screen = await show(<WhoChangedButton filePath="/demo/shop/cart.ts" />);
    await press(screen, WHO_CHANGED);
    expect(takeHandoff('whoChanged')).toEqual({ filePath: '/demo/shop/cart.ts' });
    desktop.methods.delete('get-file-sessions');
    await screen.again(<WhoChangedButton filePath="/demo/shop/cart.ts" />);
    expect(words(screen)).toBe('');
  });
});

describe('the warning on a session row', () => {
  const conflict = (file: string) => ({ file, path: `/demo/shop/${file}`, by: 'Refactor', how: 'changed' });

  it('names the first file and counts the others, and reads again as a turn ends', async () => {
    desktop.answers['get-file-conflicts'] = () => ({ s1: [conflict('orders.ts'), conflict('cart.ts')] });
    const live = desktop.state.live as Record<string, { busy: boolean }>;
    live.s1 = { busy: true };
    const screen = await show(<ConflictMark sessionId="s1" />);
    expect(words(screen)).toContain('orders.ts also changed by Refactor +1');
    desktop.answers['get-file-conflicts'] = () => ({});
    live.s1 = { busy: false };
    await screen.again(<ConflictMark sessionId="s1" />);
    await settle();
    expect(words(screen)).toBe('');
    delete live.s1;
  });

  it('shows nothing for a session with none, or on an older computer', async () => {
    desktop.answers['get-file-conflicts'] = () => ({ other: [conflict('a.ts')] });
    expect(words(await show(<ConflictMark sessionId="s1" />))).toBe('');
    await unmountAll();
    desktop.methods.delete('get-file-conflicts');
    expect(words(await show(<ConflictMark sessionId="other" />))).toBe('');
  });
});
