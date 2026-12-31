// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { dialogs, field, goOffline, goOnline, later, press, tap, tapTwice, valueOf, watchAlerts, words, write } from '@/agents/testing/quality-away';
import { putHandoff } from '@/agents/handoff';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { HandOverAgentButton } from '../HandOverAgentButton';
import { HandOverScreen } from '../HandOverScreen';

const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { back: () => mockBack(), push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));

const profile = (id: string, name: string, over: object = {}) => ({ id, name, cli: 'claude', model: '', effort: '', permissions: {}, status: 'active', approved: true, ...over });
const choices = (entries: object[] = [{ id: 'e1', text: 'Fix the cart', phase: null, taken: '' }]) => ({ entries, repositories: [{ path: '/demo/shop/api', name: 'api' }] });
const many = Array.from({ length: 21 }, (_, i) => ({ id: `m${i}`, text: `Item ${i}`, phase: 'Phase', taken: '' }));

beforeEach(() => {
  newDesktop();
  [mockBack, mockPush].forEach((mock) => mock.mockClear());
  watchAlerts();
  for (const method of ['hand-over-tonight', 'get-hand-over-choices']) desktop.methods.add(method);
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [profile('a1', 'Builder'), profile('a2', 'Tidier'), profile('a3', 'Draft', { approved: false })],
    'get-unattended-settings': () => ({ nightFrom: '22:00', nightTo: '07:00' }),
    'get-project-tree': () => ({
      projects: [
        { id: 'p', name: 'Fernwood Shop', root: '/demo/shop' },
        { id: 'q', name: 'Tidewater API', root: '/demo/api' },
      ],
    }),
    'get-hand-over-choices': () => choices(),
    'get-effective-settings': () => ({ claudeConfigDir: '/demo/account', permissionMode: 'plan' }),
    'hand-over-tonight': () => ({ ok: true }),
  });
  desktop.methods.add('get-agent-profiles').add('get-unattended-settings');
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = (props: { projectId?: string; profileId?: string } = {}) => show(<HandOverScreen {...props} />);
const checkbox = (screen: Awaited<ReturnType<typeof open>>) => screen.container.queryAll((node) => node.props.accessibilityRole === 'checkbox');

describe('Hand over tonight', () => {
  it('shows what runs it with the settings of the project, not of the repository, and sends exactly the choices', async () => {
    const screen = await open({ projectId: 'p' });
    expect(asked('get-effective-settings')).toEqual([['/demo/shop']]);
    expect(asked('check-agent-start').at(-1)).toEqual([{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop/api', cli: null, readOnly: false, claudeConfigDir: '/demo/account' }]);
    expect(words(screen)).toContain('(of the project)');
    expect(asked('hand-over-tonight')).toEqual([]);
    await press(screen, 'Fix the cart');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(asked('hand-over-tonight')).toEqual([[{ projectId: 'p', profileId: 'a1', parallel: 2, entryIds: ['e1'], startAt: expect.any(Number), until: expect.any(Number) }]]);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('does not let the button be pressed before the permissions are read', async () => {
    const settings = later();
    desktop.answers['get-effective-settings'] = settings.wait;
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Fix the cart');
    expect(words(screen)).toContain('Reading the permissions…');
    expect(await tap(screen, AWAY_WORDS.handOverButton)).toBe(false);
    await settings.answer({ permissionMode: 'plan' });
    expect(await tap(screen, AWAY_WORDS.handOverButton)).toBe(true);
  });

  it('says why the permissions could not be read, and hands nothing over', async () => {
    desktop.answers['get-effective-settings'] = () => {
      throw new Error('The folder is gone');
    };
    const screen = await open({ projectId: 'p' });
    expect(words(screen)).toContain('The folder is gone');
    await press(screen, 'Fix the cart');
    expect(await tap(screen, AWAY_WORDS.handOverButton)).toBe(false);
  });

  it('reads the todos again each time it is opened', async () => {
    const first = await open({ projectId: 'p' });
    expect(words(first)).toContain('Fix the cart');
    await unmountAllKeepingReads();
    desktop.answers['get-hand-over-choices'] = () => choices([{ id: 'e2', text: 'Added meanwhile', phase: null, taken: '' }]);
    const again = await open({ projectId: 'p' });
    expect(words(again)).toContain('Added meanwhile');
  });

  it('keeps the ticks when the same project is chosen again, and drops them for another one', async () => {
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Fix the cart');
    await press(screen, 'Project: Fernwood Shop');
    await press(screen, 'Fernwood Shop');
    expect(checkbox(screen)[0].props.accessibilityState).toMatchObject({ checked: true });
    await press(screen, 'Project: Fernwood Shop');
    await press(screen, 'Tidewater API');
    expect(checkbox(screen)[0].props.accessibilityState).toMatchObject({ checked: false });
    expect(asked('get-hand-over-choices').at(-1)).toEqual(['q']);
  });

  it('ticks the item it was opened from, and leaves a taken one alone', async () => {
    desktop.answers['get-hand-over-choices'] = () =>
      choices([
        { id: 'e1', text: 'Fix the cart', phase: null, taken: '' },
        { id: 'e2', text: 'Already going', phase: 'Phase 2', taken: 'running' },
      ]);
    putHandoff('handOver', { itemText: 'Fix the cart' });
    const screen = await open({ projectId: 'p', profileId: 'a2' });
    expect(checkbox(screen)[0].props.accessibilityState).toMatchObject({ checked: true });
    expect(await tap(screen, 'Already going')).toBe(false);
    await press(screen, AWAY_WORDS.handOverButton);
    expect(asked('hand-over-tonight')[0]).toEqual([expect.objectContaining({ profileId: 'a2', entryIds: ['e1'] })]);
  });

  it('can untick, asks for at least one, a written time and at most twenty, before anything is sent', async () => {
    desktop.answers['get-hand-over-choices'] = () => choices(many);
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Item 0');
    await press(screen, 'Item 0');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(words(screen)).toContain(AWAY_WORDS.chooseOne);
    for (const { text } of many as { text: string }[]) await press(screen, text);
    await press(screen, AWAY_WORDS.handOverButton);
    expect(words(screen)).toContain('Choose at most 20 todos or items.');
    await press(screen, 'Item 20');
    await write(screen, AWAY_WORDS.startAt, '9pm');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(words(screen)).toContain('Write a time as 22:00.');
    await write(screen, AWAY_WORDS.startAt, '23:00');
    await write(screen, AWAY_WORDS.notAfter, 'late');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(asked('hand-over-tonight')).toEqual([]);
  });

  it('sends the repository picked and how many at once', async () => {
    desktop.answers['get-hand-over-choices'] = () => ({
      ...choices(),
      repositories: [
        { path: '/demo/shop/api', name: 'api' },
        { path: '/demo/shop/web', name: 'web' },
      ],
    });
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Repository: api');
    await press(screen, 'web');
    await press(screen, 'Agent: Builder');
    await press(screen, 'Tidier');
    await press(screen, '4');
    await press(screen, 'Fix the cart');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(asked('hand-over-tonight')[0]).toEqual([expect.objectContaining({ repository: '/demo/shop/web', profileId: 'a2', parallel: 4 })]);
  });

  it('sends once for two taps, and closes nothing when the screen was left meanwhile', async () => {
    const sent = later();
    desktop.answers['hand-over-tonight'] = sent.wait;
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Fix the cart');
    await tapTwice(screen, AWAY_WORDS.handOverButton);
    expect(asked('hand-over-tonight')).toHaveLength(1);
    await unmountAll();
    await sent.answer({ ok: true });
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('stays, with what was chosen, when the computer refuses', async () => {
    desktop.answers['hand-over-tonight'] = () => ({ error: 'That item is taken' });
    const screen = await open({ projectId: 'p' });
    await press(screen, 'Fix the cart');
    await write(screen, AWAY_WORDS.startAt, '23:30');
    await press(screen, AWAY_WORDS.handOverButton);
    expect(words(screen)).toContain('That item is taken');
    expect(valueOf(screen, AWAY_WORDS.startAt)).toBe('23:30');
    expect(checkbox(screen)[0].props.accessibilityState).toMatchObject({ checked: true });
    expect(mockBack).not.toHaveBeenCalled();
    expect(dialogs).toEqual([]);
  });

  it.each([
    ['no agent that can start', { 'get-agent-profiles': () => [] }, AWAY_WORDS.noAgent],
    ['no project', { 'get-project-tree': () => ({ projects: [] }) }, AWAY_WORDS.noProject],
    ['no open todo', { 'get-hand-over-choices': () => choices([]) }, AWAY_WORDS.noChoice],
    ['choices the computer refuses', { 'get-hand-over-choices': () => ({ error: 'The plan cannot be read' }) }, 'The plan cannot be read'],
    ['settings the computer refuses', { 'get-unattended-settings': () => ({ error: 'Not now' }) }, 'Not now'],
  ])('says it with %s', async (_name, answers, text) => {
    Object.assign(desktop.answers, answers);
    expect(words(await open({ projectId: 'p' }))).toContain(text);
  });

  it('shows no form while the computer is away, and the form once it is back', async () => {
    goOffline();
    const screen = await open({ projectId: 'p' });
    expect(words(screen)).toContain('The computer is not connected.');
    expect(await tap(screen, AWAY_WORDS.handOverButton)).toBe(false);
    goOnline();
    await screen.again(<HandOverScreen projectId="p" />);
    await settle();
    expect(words(screen)).toContain('Fix the cart');
  });

  it('names what the check found, and loads while it asks', async () => {
    const check = later();
    desktop.answers['check-agent-start'] = check.wait;
    const screen = await open({ projectId: 'p' });
    expect(words(screen)).toContain('Checking before the start…');
    await check.answer({ ok: false, cli: 'claude', billing: 'subscription', account: 'Work', problems: [{ code: 'login', level: 'stop', text: 'Not logged in' }], notes: ['A note'] });
    expect(words(screen)).toContain('Account: Work');
    expect(words(screen)).toContain('Not logged in');
    expect(words(screen)).toContain('A note');
    expect(field(screen, AWAY_WORDS.startAt)).toBeDefined();
  });

  it.each([
    [{ error: 'No such agent' }, 'No such agent'],
    [null, ''],
  ])('says what the check refused: %j', async (answer, text) => {
    desktop.answers['check-agent-start'] = () => answer;
    expect(words(await open({ projectId: 'p' }))).toContain(text);
  });
});

/** The screens go, and what was read stays, as in the app when a page is left. */
async function unmountAllKeepingReads(): Promise<void> {
  const { queryClient } = jest.requireActual<typeof import('@/remote/query')>('@/remote/query');
  const clear = jest.spyOn(queryClient, 'clear').mockImplementation(() => {});
  await unmountAll();
  clear.mockRestore();
}

describe("Hand over tonight on an agent's page", () => {
  it('opens the page for an agent that can start, says why for one that cannot, and is not there on an older computer', async () => {
    const screen = await show(<HandOverAgentButton profile={profile('a1', 'Builder') as never} />);
    await press(screen, AWAY_WORDS.handOver);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/hand-over', params: { profileId: 'a1' } });
    mockPush.mockClear();
    await screen.again(<HandOverAgentButton profile={profile('a1', 'Builder', { approved: false }) as never} />);
    await press(screen, AWAY_WORDS.handOver);
    expect(mockPush).not.toHaveBeenCalled();
    expect(dialogs).toHaveLength(1);
    desktop.methods.delete('hand-over-tonight');
    await screen.again(<HandOverAgentButton profile={profile('a1', 'Builder') as never} />);
    expect(words(screen)).toBe('');
  });
});
