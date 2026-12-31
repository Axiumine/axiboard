// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { agent, asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import AgentScreen from '@/app/agents/[id]';
import AgentsScreen from '@/app/agents/index';

const mockRouter = { push: jest.fn() };
const mockTitles: string[] = [];
jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null, PageButton: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockRouter.push(to) },
  Stack: { Screen: ({ options }: { options: { title: string } }) => (mockTitles.push(options.title), null) },
  useLocalSearchParams: () => ({ id: 'a1' }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
let mockTree: object | undefined;
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: mockTree }) }));

beforeEach(() => {
  newDesktop();
  mockRouter.push.mockClear();
  mockTitles.length = 0;
  mockTree = { projects: [{ id: 'p', name: 'Fernwood Shop' }] };
});
afterEach(unmountAll);

const failing = () => {
  throw new Error('Connection lost');
};

describe('the list of the agents', () => {
  it('shows each with its CLI, how many run and its role, and opens its page', async () => {
    desktop.answers['get-agents'] = () => ({ agents: [agent('a1', { name: 'Reviewer', running: 2, role: 'Reads the changes' })] });
    const renderer = await show(<AgentsScreen />);
    expect(textsOf(renderer)).toEqual(['Reviewer', 'Claude Code · 2 running · Reads the changes']);
    await pressText(renderer, 'Reviewer');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1' } });
  });

  it('says there is none yet', async () => {
    desktop.answers['get-agents'] = () => ({ agents: [] });
    expect(textsOf(await show(<AgentsScreen />))).toEqual(['No agent yet. Make one in Axiboard on the computer.']);
  });

  it('says why it could not be read, not that there is none', async () => {
    desktop.answers['get-agents'] = failing;
    expect(textsOf(await show(<AgentsScreen />))).toEqual(['Connection lost']);
  });

  it('is empty without a word with a computer that has no agents', async () => {
    desktop.methods.clear();
    expect(textsOf(await show(<AgentsScreen />))).toEqual([]);
  });
});

const row = (sessionId: string, over: object) => ({ sessionId, title: '', projectId: null, how: 'started', startedAt: new Date().toISOString(), running: false, attention: false, cli: 'claude', ...over });
const pageOf =
  (over: object, sessions: object[], total = sessions.length) =>
  (params: any[]) => ({ agent: { ...agent('a1', { name: 'Reviewer' }), model: '', effort: '', ...over }, total, sessions: params[1] === 0 ? sessions : [row('older', { title: 'Older one' })] });

/** The style of the button that holds `label`, as it is while a finger is on it. */
const pressedStyle = (screen: Awaited<ReturnType<typeof show>>, pressed: boolean) => {
  type Fiber = { memoizedProps?: { style?: unknown }; return: Fiber | null };
  let at = screen.container.queryAll((node) => node.type === 'Text')[0].unstable_fiber as unknown as Fiber | null;
  while (at && typeof at.memoizedProps?.style !== 'function') at = at.return;
  return JSON.stringify((at!.memoizedProps!.style as (state: { pressed: boolean }) => unknown)({ pressed }));
};

describe('a row of the list', () => {
  it('is marked while pressed', async () => {
    const screen = await show(<AgentsScreen />);
    expect(pressedStyle(screen, true)).not.toBe(pressedStyle(screen, false));
  });
});

describe("an agent's page", () => {
  it('shows what it is and its sessions, and starts a new one with it', async () => {
    desktop.answers['get-agent-page'] = pageOf({ role: 'Reads the changes', model: 'opus', effort: 'high', running: 1 }, [row('s1', { title: 'Check the basket', projectId: 'p', running: true, attention: true }), row('s2', { title: 'Nightly', how: 'scheduled', running: true }), row('s3', { how: 'asked' })]);
    const renderer = await show(<AgentScreen />);
    const texts = textsOf(renderer);
    expect(mockTitles.at(-1)).toBe('Reviewer');
    expect(texts).toEqual(expect.arrayContaining(['Reads the changes', 'Claude Code · opus · high effort · 1 running', 'Check the basket', 'Session']));
    expect(texts.find((text) => text.startsWith('waiting for you · Started · Fernwood Shop'))).toBeDefined();
    expect(texts.find((text) => text.startsWith('running · Scheduled'))).toBeDefined();
    expect(texts.find((text) => text.startsWith('Asked'))).toBeDefined();
    await pressText(renderer, 'Start session');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/new', params: { agent: 'a1' } });
    await pressText(renderer, 'Check the basket');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
  });

  it('leaves the project out of a session until the projects are read', async () => {
    mockTree = undefined;
    desktop.answers['get-agent-page'] = pageOf({}, [row('s1', { projectId: 'p' })]);
    expect(textsOf(await show(<AgentScreen />)).join('\n')).not.toContain('Fernwood Shop');
  });

  it('says the defaults and that there is no session yet', async () => {
    desktop.answers['get-agent-page'] = pageOf({}, []);
    expect(textsOf(await show(<AgentScreen />))).toEqual(expect.arrayContaining(['Claude Code · Default model · Default effort', 'No session yet.']));
  });

  it('reads the older sessions when asked', async () => {
    desktop.answers['get-agent-page'] = pageOf({}, [row('s1', { title: 'Newest' })], 2);
    const renderer = await show(<AgentScreen />);
    await pressText(renderer, 'Show more');
    await settle();
    expect(asked('get-agent-page')).toEqual([
      ['a1', 0],
      ['a1', 1],
    ]);
    expect(textsOf(renderer)).toContain('Older one');
    expect(textsOf(renderer)).not.toContain('Show more');
  });

  it('says it is reading while the next page is on its way', async () => {
    desktop.answers['get-agent-page'] = (params) => (params[1] === 0 ? pageOf({}, [row('s1', {})], 2)(params) : new Promise(() => {}));
    const renderer = await show(<AgentScreen />);
    await pressText(renderer, 'Show more');
    await settle();
    expect(textsOf(renderer)).toContain('Reading…');
  });

  it("shows the computer's refusal alone, with nothing to start", async () => {
    desktop.answers['get-agent-page'] = () => ({ error: 'This agent cannot be used.' });
    const renderer = await show(<AgentScreen />);
    expect(textsOf(renderer)).toEqual(['This agent cannot be used.']);
    expect(mockTitles.at(-1)).toBe('Agent');
  });

  it('waits while the computer has not answered', async () => {
    desktop.answers['get-agent-page'] = () => new Promise(() => {});
    const renderer = await show(<AgentScreen />);
    expect(renderer.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    expect(textsOf(renderer)).toEqual([]);
  });
});
