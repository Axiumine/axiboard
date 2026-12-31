// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { openSessionWithWords, putInComposer, useChatAsked } from '@/agents/composer';
import { clearHandoffs, putHandoff, putHandoffs, takeAllHandoffs, takeHandoff, useHandoff } from '@/agents/handoff';
import { openAgentNotice } from '@/agents/notices';
import * as routes from '@/agents/routes';
import { AGENT_TABS, agentTabFigures, agentTabOf } from '@/agents/tabs';
import { desktop, hook, newDesktop, unmountAll } from '@/agents/testing/desktop';
import { getDraft, useDrafts } from '@/sessions/drafts';

const mockPush = jest.fn();
let mockViewing: string | null = null;
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/store/connection', () => ({
  useConnection: { getState: () => ({ status: { state: 'online' }, viewing: mockViewing }) },
  hasCapability: (_status: unknown, method: string) => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').desktop.methods.has(method),
}));

beforeEach(() => {
  newDesktop();
  clearHandoffs();
  useDrafts.setState({ bySession: {} });
  mockViewing = null;
  mockPush.mockClear();
});
afterEach(unmountAll);

describe('the pages of the agents', () => {
  it('take an id in their address, never anything else', () => {
    expect(routes.idParam('a1:b.c_d-e')).toBe('a1:b.c_d-e');
    for (const value of ['', 'a b', '../x', 'a/b', 'x'.repeat(201), undefined, ['a']]) expect(routes.idParam(value)).toBeUndefined();
    expect(routes.learnModeParam('tidy')).toBe('tidy');
    expect(routes.learnModeParam('other')).toBeUndefined();
  });

  it.each([
    [() => routes.openAgentPage('a1'), { pathname: '/agents/[id]', params: { id: 'a1' } }],
    [() => routes.openAgentPage('a1', 'memory'), { pathname: '/agents/[id]', params: { id: 'a1', tab: 'memory' } }],
    [() => routes.openNewAgent(), '/agents/new'],
    [() => routes.openAsk(), { pathname: '/agents/ask', params: {} }],
    [() => routes.openAsk({ profileId: null, sessionId: 's1' }), { pathname: '/agents/ask', params: { sessionId: 's1' } }],
    [() => routes.openExport('a1'), { pathname: '/agents/export', params: { id: 'a1' } }],
    [() => routes.openDuelCompare('s1'), { pathname: '/agents/duel-compare', params: { sessionId: 's1' } }],
    [() => routes.openReview('s1'), { pathname: '/agents/review', params: { sessionId: 's1' } }],
    [() => routes.openBranch('s1'), { pathname: '/agents/branch', params: { sessionId: 's1' } }],
    [() => routes.openUnattended(), '/agents/unattended'],
    [() => routes.openHandOver(), { pathname: '/agents/hand-over', params: {} }],
  ])('are opened where they are %#', (open, to) => {
    open();
    expect(mockPush).toHaveBeenCalledWith(to);
    expect(takeAllHandoffs()).toEqual({});
  });

  it('carry their texts in memory, not in the address', () => {
    const text = { question: 'Why?', selection: 'secret words' };
    routes.openAsk({ sessionId: 's1', text });
    routes.openLearn({ mode: 'lessons', projectId: 'p', phaseId: 'ph', text: { phaseTitle: 'Checkout' } });
    routes.openDuel('p', { title: 't', prompt: 'do it' });
    routes.openWhoChanged('/demo/a.ts');
    routes.openHandOver({ projectId: 'p', itemText: 'item' });
    expect(JSON.stringify(mockPush.mock.calls)).not.toMatch(/secret|Checkout|do it|demo|item/);
    expect(takeAllHandoffs()).toEqual({ ask: text, learn: { phaseTitle: 'Checkout' }, duel: { title: 't', prompt: 'do it' }, whoChanged: { filePath: '/demo/a.ts' }, handOver: { itemText: 'item' } });
  });
});

describe('a text that waits for a screen', () => {
  it('is read once', () => {
    putHandoff('newSession', 'Hello');
    expect(takeHandoff('newSession')).toBe('Hello');
    expect(takeHandoff('newSession')).toBeUndefined();
  });

  it('goes with all the others, and all of them when another computer comes in use', () => {
    putHandoffs({ newSession: 'a', ask: { question: 'b' } });
    expect(takeAllHandoffs()).toEqual({ newSession: 'a', ask: { question: 'b' } });
    expect(takeAllHandoffs()).toEqual({});
    putHandoff('newSession', 'x');
    clearHandoffs();
    expect(takeHandoff('newSession')).toBeUndefined();
  });

  it('is there from the first draw of its screen, kept there, and replaced by a newer one', async () => {
    putHandoff('newSession', 'first');
    const seen: unknown[] = [];
    const screen = await hook(() => {
      const got = useHandoff('newSession');
      seen.push(got);
      return got;
    });
    expect(seen[0]).toBe('first');
    expect(takeHandoff('newSession')).toBeUndefined();
    expect(screen.current).toBe('first');
    await act(async () => putHandoff('newSession', 'second'));
    await screen.again();
    expect(screen.current).toBe('second');
  });
});

describe('words put in a composer', () => {
  it('follow what is being written there, and replace blanks alone', () => {
    putInComposer('s1', 'one');
    putInComposer('s1', 'two');
    expect(getDraft('s1').text).toBe('one\ntwo');
    useDrafts.setState({ bySession: { s2: { text: '  \n', attachments: [] } } });
    putInComposer('s2', 'words');
    expect(getDraft('s2').text).toBe('words');
  });

  it('open the Chat of a session that is not on screen', () => {
    openSessionWithWords('s1', 'words');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1', tab: 'chat' } });
  });

  it('turn the screen of the session in sight to its Chat, with no second copy of it', async () => {
    mockViewing = 's1';
    const show = jest.fn();
    const other = jest.fn();
    await hook(() => {
      useChatAsked('s1', show);
      useChatAsked('s2', other);
    });
    await act(async () => openSessionWithWords('s1', 'a'));
    await act(async () => openSessionWithWords('s1', 'b'));
    expect(show).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    // A screen opened afterwards is not turned by what was asked before.
    const late = jest.fn();
    await hook(() => useChatAsked('s1', late));
    expect(late).not.toHaveBeenCalled();
  });
});

describe('a notification about an agent', () => {
  it('opens the tab it names, or the unattended work', () => {
    desktop.methods = new Set(['create-agent-profile']);
    expect(openAgentNotice('a1/trials')).toBe(true);
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'trials' } });
    openAgentNotice('a1/nothing');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'overview' } });
    openAgentNotice('unattended/brief');
    expect(mockPush).toHaveBeenLastCalledWith('/agents/unattended');
  });

  it('opens nothing of agents with a computer whose agents cannot be opened', () => {
    desktop.methods.clear();
    expect(openAgentNotice('a1/trials')).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe("the tabs of an agent's page", () => {
  it('are the desktop ones, the first for one that is not known', () => {
    expect(AGENT_TABS.map((tab) => tab.key)).toEqual(['overview', 'instructions', 'memory', 'skills', 'actions', 'trials', 'sessions', 'settings']);
    expect(agentTabOf('skills')).toBe('skills');
    expect(agentTabOf(['skills'])).toBe('overview');
  });

  it('show a figure for what there is some of', () => {
    expect(agentTabFigures(undefined)).toEqual({});
    expect(agentTabFigures({ figures: { memory: 2, skills: 0, actions: 1, sessions: 0 } } as never)).toEqual({ memory: '2', actions: '1' });
  });
});
