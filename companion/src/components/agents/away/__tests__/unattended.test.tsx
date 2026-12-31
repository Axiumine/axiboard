// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { dialogs, goOffline, leave, press, tap, valueOf, watchAlerts, words, write } from '@/agents/testing/quality-away';
import { AWAY_WORDS, clockOf } from '@axiboard/shared/agents-away-unattended';
import { UnattendedScreen } from '../UnattendedScreen';

const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));

const startAt = new Date(2026, 0, 1, 23, 0).getTime();
const until = new Date(2026, 0, 2, 7, 0).getTime();
const item = (id: string, over: object = {}) => ({ id, profileId: 'a1', agent: 'Builder', project: 'Fernwood Shop', text: `Work ${id}`, status: 'queued', branch: null, detail: '', sessionId: null, startAt, until, ...over });
const START = 'Start of Work q';

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  watchAlerts();
  ['get-unattended-state', 'get-morning-summary', 'change-night-item', 'cancel-night-item', 'cancel-session-wait'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-unattended-state': () => ({
      night: [item('q'), item('r', { status: 'review', branch: 'night/r', sessionId: 's2' }), item('c', { status: 'cancelled' })],
      waits: [{ id: 'w1', sessionId: 's3', session: 'Cart', text: 'for the reset' }],
    }),
    'get-morning-summary': () => [
      { kind: 'done', text: 'Total fixed', sessionId: 's4' },
      { kind: 'stopped', text: 'No quota', sessionId: null },
    ],
    'change-night-item': () => true,
    'cancel-night-item': () => true,
    'cancel-session-wait': () => true,
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('While you are away', () => {
  it('lists the branches, the night, the waits and the summary, without what was cancelled', async () => {
    const screen = await show(<UnattendedScreen />);
    expect(words(screen)).toContain('branch night/r');
    expect(words(screen)).toContain('Waits for the reset');
    expect(words(screen)).toContain('Total fixed');
    expect(words(screen)).not.toContain('Work c');
    await press(screen, `${AWAY_WORDS.openSession}: Work r`);
    await press(screen, `${AWAY_WORDS.openSession}: Cart`);
    await press(screen, `${AWAY_WORDS.openSession}: Total fixed`);
    expect(mockPush.mock.calls.map(([to]) => (to as { params: { id: string } }).params.id)).toEqual(['s2', 's3', 's4']);
  });

  it('cancels a queued item and stops a wait', async () => {
    const screen = await show(<UnattendedScreen />);
    await press(screen, 'Cancel Work q');
    await press(screen, `${AWAY_WORDS.stopWaiting}: Cart`);
    expect(asked('cancel-night-item')).toEqual([['q']]);
    expect(asked('cancel-session-wait')).toEqual([['w1']]);
  });

  it('moves the start of an item and keeps the time it ends at', async () => {
    const screen = await show(<UnattendedScreen />);
    await write(screen, START, '23:30');
    await leave(screen, START);
    const [[id, window]] = asked('change-night-item') as [[string, { startAt: number; until: number }]];
    expect([id, clockOf(window.startAt), clockOf(window.until), Object.keys(window)]).toEqual(['q', '23:30', '07:00', ['startAt', 'until']]);
  });

  it('asks for nothing on an emptied time, and says a time that is none', async () => {
    const screen = await show(<UnattendedScreen />);
    await write(screen, START, '');
    await leave(screen, START);
    expect(dialogs).toEqual([]);
    await write(screen, START, 'noon');
    await leave(screen, START);
    expect(dialogs.map((one) => one.title)).toEqual(['Write a time as 22:00.']);
    expect(asked('change-night-item')).toEqual([]);
  });

  it('keeps the time the computer refused, and sends it again when the box is left again', async () => {
    desktop.answers['change-night-item'] = () => ({ error: 'It has started' });
    const screen = await show(<UnattendedScreen />);
    await write(screen, START, '23:30');
    await leave(screen, START);
    expect(valueOf(screen, START)).toBe('23:30');
    await leave(screen, START);
    expect(asked('change-night-item')).toHaveLength(2);
  });

  it('says there is nothing where there is nothing', async () => {
    desktop.answers['get-unattended-state'] = () => ({ night: [], waits: [] });
    desktop.answers['get-morning-summary'] = () => [];
    const screen = await show(<UnattendedScreen />);
    for (const text of [AWAY_WORDS.noReview, AWAY_WORDS.noTonight, AWAY_WORDS.noWaits, AWAY_WORDS.noSummary]) expect(words(screen)).toContain(text);
  });

  it('shows nothing to act on for an older computer or one that is away', async () => {
    desktop.methods.delete('get-unattended-state');
    expect(words(await show(<UnattendedScreen />))).toContain('This computer cannot show this from here.');
    await unmountAll();
    goOffline();
    const screen = await show(<UnattendedScreen />);
    expect(words(screen)).toContain('The computer is not connected.');
    expect(await tap(screen, 'Cancel Work q')).toBe(false);
  });
});
