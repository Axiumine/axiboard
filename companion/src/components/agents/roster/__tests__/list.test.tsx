// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, fire, nav, propsOf, resetNav, row, type, watchAlerts } from '@/agents/testing/roster-words';
import AgentsScreen from '@/app/agents/index';

jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null, PageButton: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'Fernwood Shop' }] } }) }));

const session = (sessionId: string, over: object = {}) => ({ sessionId, title: '', cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: 'p', startedAt: new Date().toISOString(), running: false, attention: false, ...over });
const rows = () => [
  row({ id: 'a1', name: 'Reviewer', role: 'Keeps the basket right', model: 'opus', figures: { memory: 1, skills: 2 }, updatedAt: '2026-12-01T00:00:00Z' }),
  row({ id: 'a2', name: 'Night triage', cli: 'codex', scheduled: true, updatedAt: '2026-12-02T00:00:00Z' }),
  row({ id: 'a3', name: 'Writer', approved: false, figures: { running: 1 }, updatedAt: '2026-12-03T00:00:00Z' }),
  row({ id: 'a4', name: 'Old helper', status: 'archived', figures: { running: 2, attention: 1 } }),
];
const editable = (over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'create-agent-profile': () => ({ id: 'new' }),
    'get-agent-profiles': rows,
    'get-agent-sessions': () => ({ rows: [session('s1', { title: 'Check the basket', running: true, attention: true }), session('s2', { cli: 'codex' }), session('s3', { running: true }), session('s4')], total: 4 }),
    'duplicate-agent-profile': () => ({ id: 'a9' }),
    'set-agent-profile-status': () => ({}),
    'delete-agent-profile': () => ({ pausedSchedules: 1 }),
    ...over,
  });

beforeEach(() => {
  newDesktop();
  resetNav();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const names = (texts: string[]) => texts.filter((text) => ['Reviewer', 'Night triage', 'Writer', 'Old helper'].includes(text));

describe('the list with a computer that lets agents be made', () => {
  it('groups them as the computer does, the archived ones closed until opened', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    const texts = textsOf(screen);
    expect(names(texts)).toEqual(['Writer', 'Reviewer', 'Night triage']);
    expect(texts).toEqual(expect.arrayContaining(['Your agents', 'On a schedule', 'Claude Code · opus · 1 memory · 2 skills', 'Claude Code · default model · Not approved']));
    expect(texts).not.toContain('Old helper');
    await pressText(screen, 'Archived 1');
    expect(names(textsOf(screen))).toContain('Old helper');
  });

  it('says what the open sessions of each do', async () => {
    editable();
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1', agentId: 'a3' }] }];
    const word = async (live: object) => {
      desktop.state.live = { s1: live };
      const screen = await show(<AgentsScreen />);
      return screen.container.queryAll((node) => String(node.props.accessibilityLabel).startsWith('Writer, ')).map((node) => String(node.props.accessibilityLabel).split(', ').at(-1));
    };
    expect(await word({ busy: true })).toEqual(['1 Working']);
    expect(await word({ awaiting: { since: 1, until: 2, for: [{ kind: 'time', at: 2 }] } })).toEqual(['1 Awaiting']);
    expect(await word({})).toEqual(['1 Open']);
    desktop.state.live = {};
  });

  it('orders them by name when asked, and searches names and what they are for, the archived too', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Name');
    expect(names(textsOf(screen))).toEqual(['Reviewer', 'Writer', 'Night triage']);
    await pressText(screen, 'Recent');
    await type(screen, 'Search agents', 'HELPER');
    expect(names(textsOf(screen))).toEqual(['Old helper']);
    await type(screen, 'Search agents', 'the basket');
    expect(names(textsOf(screen))).toEqual(['Reviewer']);
    await type(screen, 'Search agents', 'nothing like it');
    expect(textsOf(screen)).toContain('No agent matches your search.');
  });

  it('opens a page, and starts a session only with one that can start', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Reviewer');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1' } });
    await pressLabel(screen, 'New session with Reviewer');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new', params: { agent: 'a1' } });
    expect(propsOf(screen, 'New session with Writer')).toBeUndefined();
    await pressLabel(screen, 'New');
    await pressLabel(screen, 'New agent');
    expect(nav.push).toHaveBeenLastCalledWith('/agents/new');
  });

  it('has the menu of a row, from its button and from a long press', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'More for Reviewer');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['New session', 'Duplicate', 'Export…', 'Archive', 'Delete…']));
    await pressText(screen, 'Archive');
    await settle();
    expect(asked('set-agent-profile-status')).toEqual([['a1', 'archived']]);
    expect(textsOf(screen)).not.toContain('Duplicate');
    await fire(screen, 'Reviewer', 'onLongPress');
    expect(textsOf(screen)).toContain('Duplicate');
  });

  it('shows the last three sessions of a row, and the way to all', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'Sessions of Reviewer');
    await settle();
    const texts = textsOf(screen);
    expect(texts).toEqual(expect.arrayContaining(['Sessions 4', 'Check the basket', 'All 4 sessions']));
    expect(texts.filter((text) => text === 'New session')).toHaveLength(2);
    expect(texts.find((text) => text.startsWith('Needs you · Fernwood Shop · Claude Code'))).toBeDefined();
    expect(texts.find((text) => text.startsWith('Fernwood Shop · Codex'))).toBeDefined();
    expect(texts.find((text) => text.startsWith('running · Fernwood Shop'))).toBeDefined();
    expect(asked('get-agent-sessions')).toEqual([['a1', 0]]);
    await pressText(screen, 'Check the basket');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
    await pressText(screen, 'All 4 sessions');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'sessions' } });
    await pressLabel(screen, 'Sessions of Reviewer');
    expect(textsOf(screen)).not.toContain('Sessions 4');
  });

  it('says of a drawer that there is none, that it could not be read, and reads again', async () => {
    let fails = true;
    editable({
      'get-agent-sessions': () => {
        if (fails) throw new Error('Connection lost');
        return { rows: [], total: 0 };
      },
    });
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'Sessions of Reviewer');
    await settle();
    expect(textsOf(screen)).toContain('Connection lost Tap to retry.');
    expect(textsOf(screen)).not.toContain('Sessions 0');
    fails = false;
    await pressText(screen, 'Connection lost Tap to retry.');
    await settle();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Sessions 0', 'No session yet.']));
  });

  it('says reading in a drawer, not zero sessions', async () => {
    editable({ 'get-agent-sessions': () => new Promise(() => {}) });
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'Sessions of Reviewer');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Sessions', 'Loading…']));
  });

  it('explains what an agent is while there is none', async () => {
    editable({ 'get-agent-profiles': () => [] });
    const screen = await show(<AgentsScreen />);
    expect(textsOf(screen)).toContain('Create your first agent');
    await pressText(screen, 'New agent');
    expect(nav.push).toHaveBeenLastCalledWith('/agents/new');
  });

  it('says why it could not be read, and reads again', async () => {
    let fails = true;
    editable({ 'get-agent-profiles': () => (fails ? { error: 'The database is busy.' } : rows()) });
    const screen = await show(<AgentsScreen />);
    expect(textsOf(screen)).toContain('The agents could not be read. The database is busy.');
    fails = false;
    await pressText(screen, 'Retry');
    await settle();
    expect(names(textsOf(screen))).toContain('Reviewer');
  });

  it('turns while it reads', async () => {
    editable({ 'get-agent-profiles': () => new Promise(() => {}) });
    const screen = await show(<AgentsScreen />);
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
  });

  it('says offline in the list and in a drawer, and offers nothing read', async () => {
    editable();
    desktop.state.status = { state: 'offline' };
    const screen = await show(<AgentsScreen />);
    expect(textsOf(screen)).toContain('The computer is not connected.');
    expect(asked('get-agent-profiles')).toEqual([]);
  });
});

describe('the list with a computer from before', () => {
  it('has no New, no menu and no start: the page as it was', async () => {
    const screen = await show(<AgentsScreen />);
    expect(textsOf(screen)).toEqual(['Reviewer', 'Claude Code', 'Night triage', 'Codex']);
    expect(propsOf(screen, 'New agent')).toBeUndefined();
    expect(propsOf(screen, 'More for Reviewer')).toBeUndefined();
    expect(asked('get-agent-profiles')).toEqual([]);
  });
});

describe('a delete from a row', () => {
  it('asks first', async () => {
    const alerts = watchAlerts();
    editable();
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'More for Reviewer');
    await pressText(screen, 'Delete…');
    expect(asked('delete-agent-profile')).toEqual([]);
    await alerts.press('Delete');
    expect(asked('delete-agent-profile')).toEqual([['a1']]);
  });
});

describe('a duplicate from a row', () => {
  it('opens its Settings, unless the user has gone on while it was made', async () => {
    editable();
    const screen = await show(<AgentsScreen />);
    await pressLabel(screen, 'More for Reviewer');
    await pressText(screen, 'Duplicate');
    await settle();
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a9', tab: 'settings' } });
    nav.push.mockClear();
    nav.focused = false;
    await pressLabel(screen, 'More for Reviewer');
    await pressText(screen, 'Duplicate');
    await settle();
    expect(asked('duplicate-agent-profile')).toHaveLength(2);
    expect(nav.push).not.toHaveBeenCalled();
  });
});
