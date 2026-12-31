// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { putHandoff, takeHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { choose, goOffline, later, press, tap, tapTwice, watchAlerts, words } from '@/agents/testing/quality-away';
import { DUEL_KEPT_NOTE, DUEL_NEEDS_REPOSITORY, TWO_AGENTS_NEEDED } from '@axiboard/shared/agents-quality-words';
import { DuelCompareScreen } from '../DuelCompareScreen';
import { DuelScreen } from '../DuelScreen';

const mockReplace = jest.fn();
let mockFocused = true;
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { replace: (to: unknown) => mockReplace(to) }, Stack: { Screen: () => null }, useNavigation: () => ({ isFocused: () => mockFocused }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const profile = (id: string, name: string, cli = 'claude', over: object = {}) => ({ id, name, cli, model: '', effort: '', permissions: {}, status: 'active', approved: true, ...over });
const START = 'Start both';
let profiles: object[];

beforeEach(() => {
  newDesktop();
  mockReplace.mockClear();
  mockFocused = true;
  watchAlerts();
  takeHandoff('duel');
  profiles = [profile('a1', 'Builder'), profile('a2', 'Tidier'), profile('a3', 'Other', 'codex')];
  ['get-agent-profiles', 'get-agent-duel-repositories', 'start-agent-duel', 'get-agent-duel', 'keep-agent-duel'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => profiles,
    'get-agent-duel-repositories': () => ['/demo/shop'],
    'get-effective-settings': () => ({ permissionMode: 'plan' }),
    'start-agent-duel': () => ({ sessionId: 's9' }),
    'keep-agent-duel': () => true,
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

async function open(focused = true) {
  putHandoff('duel', { title: 'Cart total', prompt: 'Fix the total' });
  mockFocused = focused;
  return show(<DuelScreen projectId="p" />);
}

describe('Try with two agents', () => {
  it('shows what both may do, then starts two different CLIs with the work as it was handed over', async () => {
    const screen = await open();
    expect(words(screen)).toContain('(of the folder)');
    expect(asked('get-effective-settings')).toEqual([['/demo/shop']]);
    expect(
      asked('check-agent-start')
        .map(([one]) => (one as { profileId: string }).profileId)
        .sort(),
    ).toEqual(['a1', 'a3']);
    expect(asked('start-agent-duel')).toEqual([]);
    await press(screen, START);
    expect(asked('start-agent-duel')).toEqual([[{ projectId: 'p', title: 'Cart total', prompt: 'Fix the total', profileIds: ['a1', 'a3'], folder: '/demo/shop' }]]);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's9' } });
  });

  it('does not start before the permissions of the folder are read, those of now and not of before', async () => {
    const settings = later();
    desktop.answers['get-effective-settings'] = settings.wait;
    const screen = await open();
    expect(words(screen)).toContain('Reading the permissions…');
    expect(await tap(screen, START)).toBe(false);
    await settings.answer({});
    expect(await tap(screen, START)).toBe(true);
  });

  it('does not start when the permissions could not be read', async () => {
    desktop.answers['get-effective-settings'] = () => {
      throw new Error('No folder');
    };
    const screen = await open();
    expect(words(screen)).toContain('No folder');
    expect(await tap(screen, START)).toBe(false);
  });

  it('starts once for two taps, and stays off once started', async () => {
    const started = later();
    desktop.answers['start-agent-duel'] = started.wait;
    const screen = await open();
    await tapTwice(screen, START);
    expect(asked('start-agent-duel')).toHaveLength(1);
    await started.answer({ sessionId: 's9' });
    expect(await tap(screen, START)).toBe(false);
  });

  it('does not take away who went elsewhere while it started', async () => {
    const screen = await open(false);
    await press(screen, START);
    expect(asked('start-agent-duel')).toHaveLength(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('says a refusal and can be tried again', async () => {
    desktop.answers['start-agent-duel'] = () => ({ error: 'The worktree could not be made' });
    const screen = await open();
    await press(screen, START);
    expect(words(screen)).toContain('The worktree could not be made');
    await press(screen, START);
    expect(asked('start-agent-duel')).toHaveLength(2);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('refuses the same agent twice, and takes another repository', async () => {
    desktop.answers['get-agent-duel-repositories'] = () => ['/demo/shop', '/demo/web'];
    const screen = await open();
    await choose(screen, 'Second: Other (codex)', 'Builder (claude)');
    expect(await tap(screen, START)).toBe(false);
    await choose(screen, 'Second: Builder (claude)', 'Tidier (claude)');
    await choose(screen, 'First: Builder (claude)', 'Other (codex)');
    await choose(screen, 'Repository: /demo/shop', '/demo/web');
    await press(screen, START);
    expect(asked('start-agent-duel')[0]).toEqual([expect.objectContaining({ profileIds: ['a3', 'a2'], folder: '/demo/web' })]);
  });

  it('puts on screen another agent in place of one that can no longer start', async () => {
    const screen = await open();
    profiles = [profile('a1', 'Builder'), profile('a2', 'Tidier'), profile('a3', 'Other', 'codex', { status: 'paused' })];
    const { queryClient } = jest.requireActual<typeof import('@/remote/query')>('@/remote/query');
    const { act } = jest.requireActual<typeof import('react')>('react');
    const { settle } = jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop');
    await act(async () => void queryClient.invalidateQueries({ queryKey: ['agent'] }));
    await settle();
    expect(words(screen)).not.toContain('Other (codex)');
    expect(await tap(screen, START)).toBe(false);
  });

  it('names the account, the problems and the notes of the check', async () => {
    desktop.answers['check-agent-start'] = () => ({
      ok: false,
      cli: 'claude',
      billing: 'subscription',
      account: 'Work',
      problems: [
        { code: 'login', level: 'stop', text: 'Not logged in' },
        { code: 'quota', level: 'warn', text: 'Little quota' },
      ],
      notes: ['A note'],
    });
    const screen = await open();
    for (const text of ['Account: Work', 'Not logged in', 'Little quota', 'A note']) expect(words(screen)).toContain(text);
  });

  it('says it is checking, and why the check could not be made', async () => {
    const check = later();
    desktop.answers['check-agent-start'] = check.wait;
    const screen = await open();
    expect(words(screen)).toContain('Checking before the start…');
    await check.refuse('The computer is busy');
    expect(words(screen)).toContain('The computer is busy');
  });

  it('says what the check refused', async () => {
    desktop.answers['check-agent-start'] = () => ({ error: 'No such agent' });
    expect(words(await open())).toContain('No such agent');
  });

  it.each([
    ['one agent', () => (profiles = [profile('a1', 'Builder')]), TWO_AGENTS_NEEDED],
    ['no repository', () => (desktop.answers['get-agent-duel-repositories'] = () => []), DUEL_NEEDS_REPOSITORY],
    ['an older computer', () => desktop.methods.delete('start-agent-duel'), 'Update Axiboard on the computer to use this.'],
    ['a computer that is away', goOffline, 'The computer is not connected.'],
    ['repositories that cannot be read', () => (desktop.answers['get-agent-duel-repositories'] = () => ({ error: 'No git' })), 'No git'],
  ])('starts nothing with %s', async (_name, arrange, text) => {
    arrange();
    const screen = await open();
    expect(words(screen)).toContain(text);
    expect(await tap(screen, START)).toBe(false);
  });

  it('asks to be opened again when the work was not handed over', async () => {
    expect(words(await show(<DuelScreen projectId="p" />))).toContain('Open this again');
  });
});

const side = (slot: number, name: string, over: object = {}) => ({ slot, profileName: name, cli: 'claude', sessionId: `s${slot}`, worktreePath: `/demo/wt${slot}`, branch: `try/${slot}`, running: false, files: [{ path: 'cart.ts', added: 2, removed: 1 }], diff: '', risks: [], costUsd: null, tokens: 2000, ...over });
const duel = (over: object = {}) => ({ id: 'd1', title: 'Cart total', kept: null, sides: [side(0, 'Builder', { running: true, risks: ['Touches the database'] }), side(1, 'Tidier')], ...over });
const compare = () => show(<DuelCompareScreen sessionId="s0" />);

describe('comparing the two tries', () => {
  it('keeps the one chosen, and offers no other while it is being read again', async () => {
    let view = duel();
    desktop.answers['get-agent-duel'] = () => view;
    const screen = await compare();
    expect(words(screen)).toContain('Touches the database');
    expect(words(screen)).toContain('1 files, +2 −1');
    const reread = later();
    desktop.answers['get-agent-duel'] = reread.wait;
    await press(screen, 'Keep this one: Builder');
    expect(asked('keep-agent-duel')).toEqual([['d1', 0]]);
    expect(await tap(screen, 'Keep this one: Tidier')).toBe(false);
    view = duel({ kept: 0 });
    await reread.answer(view);
    expect(words(screen)).toContain(DUEL_KEPT_NOTE);
    expect(await tap(screen, 'Keep this one: Tidier')).toBe(false);
    expect(await tap(screen, 'Kept: Builder')).toBe(false);
  });

  it('keeps nothing after a read that failed, or offline', async () => {
    desktop.answers['get-agent-duel'] = () => duel();
    const screen = await compare();
    desktop.answers['get-agent-duel'] = () => ({ error: 'Gone' });
    await press(screen, 'Read again');
    expect(words(screen)).toContain('Gone');
    expect(await tap(screen, 'Keep this one: Tidier')).toBe(false);
    goOffline();
    await screen.again(<DuelCompareScreen sessionId="s0" />);
    expect(await tap(screen, 'Keep this one: Tidier')).toBe(false);
    expect(asked('keep-agent-duel')).toEqual([]);
  });

  it('says a refusal to keep', async () => {
    desktop.answers['get-agent-duel'] = () => duel();
    desktop.answers['keep-agent-duel'] = () => ({ error: 'Still running' });
    const screen = await compare();
    await press(screen, 'Keep this one: Tidier');
    expect(words(screen)).toContain('Still running');
  });

  it('draws a long diff a page at a time', async () => {
    const diff = ['diff --git a/a b/a', '--- a/a', '+++ b/a', '@@ -1 +1 @@', ...Array.from({ length: 700 }, (_, i) => `+line ${i}`)].join('\n');
    desktop.answers['get-agent-duel'] = () => duel({ sides: [side(0, 'Builder', { diff }), side(1, 'Tidier')] });
    const screen = await compare();
    expect(words(screen)).toContain('No change yet.');
    expect(words(screen)).not.toContain('line 0');
    await press(screen, 'Show the diff');
    expect(words(screen)).toContain('line 0');
    expect(words(screen)).not.toContain('line 650');
    await press(screen, 'Show more');
    await press(screen, 'Show more');
    expect(words(screen)).toContain('line 650');
    await press(screen, 'Hide the diff');
    expect(words(screen)).not.toContain('line 0');
  });

  it('says so of a session that is no try', async () => {
    desktop.answers['get-agent-duel'] = () => null;
    expect(words(await compare())).toContain('This session is not one of a two-agent try.');
  });
});
