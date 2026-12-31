// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, later, nav, profile, resetNav, watchAlerts } from '@/agents/testing/roster-words';
import { OverviewTab } from '@/components/agents/words/OverviewTab';
import type { AgentProfile } from '@axiboard/shared/agent-profile';

const mockRun = jest.fn();
jest.mock('@/agents/actions/run', () => ({ runAgentAction: (action: unknown) => mockRun(action) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'Fernwood Shop', status: 'active' }] } }) }));
jest.mock('@/components/agents/away/UnattendedCards', () => ({ UnattendedCards: () => null }));
jest.mock('@/components/agents/learn/LearningsCard', () => ({ LearningsCard: () => null }));

const session = (sessionId: string, over: object = {}) => ({ sessionId, title: sessionId, cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: 'p', startedAt: new Date().toISOString(), running: false, attention: false, ...over });
const memory = (entries: object[]) => ({ entries, used: 600, budget: 6000 });
const entry = (id: string, state: 'active' | 'proposed') => ({ id, state, updatedAt: new Date().toISOString() });
const editable = (over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'get-agent-memory': () => memory([]),
    'get-agent-skills': () => [],
    'get-agent-trials': () => ({ proposal: null, run: null }),
    'get-agent-actions': () => [],
    'get-agent-sessions': () => ({ rows: [], total: 0 }),
    'get-agent-context': () => ({ text: 'You are Reviewer.\n\nTake with care.' }),
    'approve-agent-profile': () => profile(),
    'get-claude-accounts': () => ({ accounts: [{ id: '/work', label: 'Work' }] }),
    ...over,
  });
const open = (over: Partial<AgentProfile> = {}) => show(<OverviewTab profile={profile(over)} row={undefined} reload={() => {}} />);
const frame = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

beforeEach(() => {
  newDesktop();
  resetNav();
  mockRun.mockClear();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('what waits for the user', () => {
  it('is not there when nothing waits', async () => {
    editable();
    expect(textsOf(await open())).not.toContain('Needs you');
  });

  it('counts and leads to the instructions, the memory and the skills', async () => {
    editable({
      'get-agent-memory': () => memory([entry('m1', 'proposed'), entry('m2', 'proposed'), entry('m3', 'active')]),
      'get-agent-skills': () => [
        { id: 'k1', name: 'safe-migration', body: '', proposal: {} },
        { id: 'k2', name: 'release-notes', body: 'Old', proposal: {} },
        { id: 'k3', name: 'quiet', body: 'x', proposal: null },
      ],
      'get-agent-trials': () => ({ proposal: {}, run: null }),
    });
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['5 to look at', 'A change of the instructions', '2 new memories proposed', 'A new skill: safe-migration', 'A change to the skill release-notes']));
    await pressText(screen, 'See the change');
    await pressText(screen, 'Review');
    expect(nav.setParams.mock.calls.map((call) => call[0])).toEqual([{ tab: 'instructions' }, { tab: 'memory' }]);
  });

  // The address still said the tab after it was changed by hand, and the button did nothing.
  it('leads there again after the tab was changed by hand', async () => {
    editable({ 'get-agent-memory': () => memory([entry('m1', 'proposed')]) });
    nav.params = { tab: 'memory' };
    const screen = await open();
    expect(textsOf(screen)).toContain('1 new memory proposed');
    await pressText(screen, 'Review');
    await frame();
    expect(nav.setParams.mock.calls.map((call) => call[0])).toEqual([{ tab: undefined }, { tab: 'memory' }]);
  });

  it('approves an agent once, after its instructions can be read', async () => {
    const answer = later<AgentProfile>();
    editable({ 'approve-agent-profile': () => answer.promise });
    const screen = await open({ approved: false });
    expect(textsOf(screen).join('\n')).toContain('it starts once you approve it');
    await pressText(screen, 'Read the instructions');
    expect(nav.setParams).toHaveBeenCalledWith({ tab: 'instructions' });
    expect(asked('approve-agent-profile')).toEqual([]);
    await pressText(screen, 'Approve');
    expect(await pressText(screen, 'Approve')).toBe(false);
    await act(async () => answer.give(profile()));
    await settle();
    expect(asked('approve-agent-profile')).toEqual([['a1']]);
  });

  it('says why an approval was refused', async () => {
    const alerts = watchAlerts();
    editable({ 'approve-agent-profile': () => ({ error: 'It changed. Read it again.' }) });
    const screen = await open({ approved: false });
    await pressText(screen, 'Approve');
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'It changed. Read it again.']);
  });
});

describe('the other cards of the Overview', () => {
  it('runs an action, and says where one is made when there is none', async () => {
    editable();
    expect(textsOf(await open())).toContain('None yet: the Actions tab makes one.');
    newDesktop();
    const action = { id: 'x', profileId: 'a1', name: 'Check the diff', prompt: 'Check', opens: 'ask', shortcut: '', sortOrder: 0 };
    editable({ 'get-agent-actions': () => [action] });
    await pressText(await open(), '▶ Check the diff');
    expect(mockRun).toHaveBeenCalledWith(action);
  });

  it('shows the sessions open now and the last five that ended', async () => {
    desktop.state.live = { s1: { busy: true } };
    desktop.answers['get-projects'] = () => [];
    editable({
      'get-agent-sessions': () => ({ rows: [session('s1', { running: true }), session('s2', { running: true, attention: true }), session('s3', { running: true, title: '', cli: null }), ...['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => session(id, { how: 'asked', fromSessionId: 'gone' }))], total: 9 }),
    });
    desktop.answers['get-projects'] = () => [];
    const screen = await open();
    const texts = textsOf(screen);
    expect(texts).toEqual(expect.arrayContaining(['3 sessions', 's1', 'p5', 'New session']));
    expect(texts).not.toContain('p6');
    for (const start of ['Working · Claude Code · Fernwood Shop', 'Needs input · Claude Code', 'Open · Fernwood Shop', 'Claude Code · Fernwood Shop · asked from “another session”']) expect(texts.some((text) => text.startsWith(start))).toBe(true);
    await pressText(screen, 's2');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/session/[id]', params: { id: 's2' } });
    desktop.state.live = {};
  });

  it('says one session, or nothing yet', async () => {
    desktop.answers['get-projects'] = () => [];
    editable({ 'get-agent-sessions': () => ({ rows: [session('s1', { running: true })], total: 1 }) });
    const texts = textsOf(await open());
    expect(texts).toContain('1 session');
    expect(texts.filter((text) => text === 'Nothing yet.')).toHaveLength(1);
  });

  it('says what it runs with, its account and its permissions, what it is for and its memory', async () => {
    editable({ 'get-agent-memory': () => memory([entry('m', 'active')]) });
    let texts = textsOf(await open({ claudeConfigDir: '/work', model: 'opus', permissions: { permissionMode: 'plan' } }));
    expect(texts).toEqual(expect.arrayContaining(['Claude Code, opus, default effort', 'Account: Work', 'Permissions: Plan Mode', 'Reads the changes', '10% of what fits']));
    expect(texts.some((text) => text.startsWith('1 memory. Last one'))).toBe(true);
    texts = textsOf(await open({ cli: 'codex', role: '' }));
    expect(texts).toEqual(expect.arrayContaining(['Codex, default model, default effort', 'Account: Codex login', 'Permissions: the ones of the folder', 'Not said yet: Settings › What it is for.']));
    expect(texts.join('\n')).toContain('AGENTS.md');
    expect(textsOf(await open())).toContain('Account: Automatic');
  });

  it('opens the exact text of what a session receives, and closes it', async () => {
    editable();
    const screen = await open();
    await pressText(screen, 'See the exact text');
    await settle();
    expect(textsOf(screen)).toContain('You are Reviewer.\n\nTake with care.');
    await pressText(screen, 'Close');
    expect(textsOf(screen)).not.toContain('You are Reviewer.\n\nTake with care.');
  });

  it('says of each card why it is not there: an error, a read on its way, offline', async () => {
    const refused = () => ({ error: 'Busy.' });
    editable({ 'get-agent-memory': refused, 'get-agent-actions': refused, 'get-agent-sessions': refused, 'get-agent-context': refused });
    expect(textsOf(await open()).filter((text) => text === 'Busy.').length).toBeGreaterThanOrEqual(5);
    newDesktop();
    const never = () => new Promise(() => {});
    editable({ 'get-agent-memory': never, 'get-agent-actions': never, 'get-agent-sessions': never, 'get-agent-context': never });
    expect(textsOf(await open()).filter((text) => text === 'Loading…').length).toBeGreaterThanOrEqual(5);
    newDesktop();
    editable();
    desktop.state.status = { state: 'offline' };
    const texts = textsOf(await open());
    expect(texts.filter((text) => text === 'The computer is not connected.').length).toBeGreaterThanOrEqual(5);
    expect(texts).not.toContain('Nothing yet.');
  });
});
