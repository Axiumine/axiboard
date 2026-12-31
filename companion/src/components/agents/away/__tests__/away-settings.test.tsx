// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { field, goOffline, goOnline, leave, press, tap, valueOf, watchAlerts, words, write } from '@/agents/testing/quality-away';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { AwaySettings } from '../AwaySettings';
import { UnattendedCards } from '../UnattendedCards';
import { WeeklyLimit } from '../WeeklyLimit';

const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const settings = { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '08:00' };
let saved: typeof settings;
let weekly: number;

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  watchAlerts();
  saved = { ...settings };
  weekly = 0;
  ['get-unattended-settings', 'save-unattended-settings', 'get-agent-usage', 'set-agent-weekly-limit', 'get-unattended-state'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-unattended-settings': () => saved,
    'save-unattended-settings': ([change]: object[]) => (saved = { ...saved, ...change }),
    'get-agent-usage': () => ({ sessions: 1, tokens: 1500, weeklyTokens: weekly, costUsd: 1.5, isPartial: true }),
    'set-agent-weekly-limit': () => true,
    'get-unattended-state': () => ({
      night: [
        { profileId: 'a1', status: 'queued' },
        { profileId: 'other', status: 'review' },
      ],
      waits: [],
    }),
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('While you are away, in the settings', () => {
  it('saves each value alone, as the field is left', async () => {
    const screen = await show(<AwaySettings />);
    await write(screen, AWAY_WORDS.byDayLabel, '75');
    expect(asked('save-unattended-settings')).toEqual([]);
    await leave(screen, AWAY_WORDS.byDayLabel);
    await write(screen, AWAY_WORDS.atNightLabel, '50');
    await leave(screen, AWAY_WORDS.atNightLabel);
    await write(screen, AWAY_WORDS.nightBegins, '23:00');
    await leave(screen, AWAY_WORDS.nightBegins);
    await write(screen, AWAY_WORDS.nightEnds, '06:00');
    await leave(screen, AWAY_WORDS.nightEnds);
    await write(screen, AWAY_WORDS.morningLabel, '');
    await leave(screen, AWAY_WORDS.morningLabel);
    await press(screen, `${AWAY_WORDS.unread}: ${AWAY_WORDS.unreadStart}`);
    await press(screen, AWAY_WORDS.unreadHold);
    await press(screen, `${AWAY_WORDS.unread}: ${AWAY_WORDS.unreadHold}`);
    await press(screen, AWAY_WORDS.unreadStart);
    expect(asked('save-unattended-settings').map(([change]) => change)).toEqual([{ reserveDay: 75 }, { reserveNight: 50 }, { nightFrom: '23:00' }, { nightTo: '06:00' }, { morningAt: '' }, { unread: 'hold' }, { unread: 'start' }]);
  });

  it('refuses a percent out of range and a time that is none, without sending', async () => {
    const screen = await show(<AwaySettings />);
    await write(screen, AWAY_WORDS.byDayLabel, '101');
    await leave(screen, AWAY_WORDS.byDayLabel);
    expect(words(screen)).toContain('A percent is from 0 to 100.');
    await write(screen, AWAY_WORDS.nightBegins, '');
    await leave(screen, AWAY_WORDS.nightBegins);
    expect(words(screen)).toContain('Write a time as 22:00.');
    expect(asked('save-unattended-settings')).toEqual([]);
  });

  it('keeps what was typed when the computer drops, and sends it when the field is left again', async () => {
    const screen = await show(<AwaySettings />);
    await write(screen, AWAY_WORDS.byDayLabel, '60');
    desktop.answers['save-unattended-settings'] = () => {
      throw new Error('The connection was lost');
    };
    await leave(screen, AWAY_WORDS.byDayLabel);
    goOffline();
    await screen.again(<AwaySettings />);
    expect(valueOf(screen, AWAY_WORDS.byDayLabel)).toBe('60');
    expect(words(screen)).toContain('The computer is not connected.');
    goOnline();
    await screen.again(<AwaySettings />);
    desktop.answers['save-unattended-settings'] = () => true;
    await leave(screen, AWAY_WORDS.byDayLabel);
    expect(asked('save-unattended-settings')).toEqual([[{ reserveDay: 60 }], [{ reserveDay: 60 }]]);
  });

  it('shows nothing for a computer without it, connected or not', async () => {
    desktop.methods.delete('get-unattended-settings');
    const screen = await show(<AwaySettings />);
    expect(words(screen)).toBe('');
    goOffline();
    await screen.again(<AwaySettings />);
    expect(words(screen)).toBe('');
  });

  it('opens what goes on, and says why it cannot read the settings', async () => {
    desktop.answers['get-unattended-settings'] = () => ({ error: 'Not readable' });
    const screen = await show(<AwaySettings />);
    expect(words(screen)).toContain('Not readable');
    expect(field(screen, AWAY_WORDS.byDayLabel)).toBeUndefined();
    await press(screen, `Show: ${AWAY_WORDS.queue}`);
    expect(mockPush).toHaveBeenCalledWith('/agents/unattended');
  });
});

describe('the weekly limit of an agent', () => {
  const profile = { id: 'a1' } as never;
  const open = () => show(<WeeklyLimit profile={profile} />);

  it('sends the number of tokens, with or without separators, and zero for none', async () => {
    weekly = 100;
    const screen = await open();
    expect(valueOf(screen, AWAY_WORDS.weeklyLabel)).toBe('100');
    await write(screen, AWAY_WORDS.weeklyLabel, '2,000 000');
    await leave(screen, AWAY_WORDS.weeklyLabel);
    await write(screen, AWAY_WORDS.weeklyLabel, '');
    await leave(screen, AWAY_WORDS.weeklyLabel);
    expect(asked('set-agent-weekly-limit')).toEqual([
      ['a1', 2000000],
      ['a1', 0],
    ]);
  });

  it('refuses what is not a number, and keeps what the computer did not take', async () => {
    const screen = await open();
    await write(screen, AWAY_WORDS.weeklyLabel, 'a lot');
    await leave(screen, AWAY_WORDS.weeklyLabel);
    expect(words(screen)).toContain('That is not a number of tokens.');
    expect(asked('set-agent-weekly-limit')).toEqual([]);
    desktop.answers['set-agent-weekly-limit'] = () => ({ error: 'Too high' });
    await write(screen, AWAY_WORDS.weeklyLabel, '5');
    await leave(screen, AWAY_WORDS.weeklyLabel);
    expect(words(screen)).toContain('Too high');
    expect(valueOf(screen, AWAY_WORDS.weeklyLabel)).toBe('5');
    desktop.answers['set-agent-weekly-limit'] = () => true;
    await leave(screen, AWAY_WORDS.weeklyLabel);
    expect(asked('set-agent-weekly-limit')).toHaveLength(2);
  });

  it('cannot be written offline, and is not there for a computer without it', async () => {
    goOffline();
    expect(words(await open())).toContain('The computer is not connected.');
    await unmountAll();
    goOnline();
    desktop.methods.delete('get-agent-usage');
    expect(words(await open())).toBe('');
  });

  it('says loading, or why the usage is not read', async () => {
    desktop.answers['get-agent-usage'] = () => new Promise(() => {});
    expect(words(await open())).toContain('Loading…');
    await unmountAll();
    await act(async () => {});
    desktop.answers['get-agent-usage'] = () => ({ error: 'No index' });
    await settle();
    expect(words(await open())).toContain('No index');
  });
});

describe("the cards on an agent's Overview", () => {
  const profile = { id: 'a1' } as never;

  it("show the week, this agent's own work, and lead to the hand over and the queue", async () => {
    weekly = 2000;
    const screen = await show(<UnattendedCards profile={profile} />);
    expect(words(screen)).toContain('1 session');
    expect(words(screen)).toContain('1,500 tokens of 2,000');
    expect(words(screen)).toContain('1.50');
    expect(words(screen)).toContain(AWAY_WORDS.unknownPrices);
    expect(words(screen)).toContain('1 handed over, 0 to review');
    await press(screen, `${AWAY_WORDS.handOver}…`);
    await press(screen, `Show: ${AWAY_WORDS.away}`);
    expect(mockPush.mock.calls).toEqual([[{ pathname: '/agents/hand-over', params: { profileId: 'a1' } }], ['/agents/unattended']]);
  });

  it('show no price that is not known and no limit that is not set', async () => {
    desktop.answers['get-agent-usage'] = () => ({ sessions: 2, tokens: 1, weeklyTokens: 0, costUsd: null, isPartial: false });
    const screen = await show(<UnattendedCards profile={profile} />);
    expect(words(screen)).not.toContain('At API prices');
    expect(words(screen)).not.toContain(' of ');
  });

  it('are not there on an older computer', async () => {
    desktop.methods.delete('get-agent-usage');
    desktop.methods.delete('get-unattended-state');
    const screen = await show(<UnattendedCards profile={profile} />);
    expect(words(screen)).toBe('');
    expect(await tap(screen, `${AWAY_WORDS.handOver}…`)).toBe(false);
  });
});
