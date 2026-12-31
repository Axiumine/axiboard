// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { asked, desktop, hook, newDesktop, unmountAll } from '@/agents/testing/desktop';
import { computer, nav, resetNav } from '@/agents/testing/roster-words';
import { openSession, useAccountLabel, useProjectName, useSessionName, useShowAgentTab } from '@/agents/words/reads';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'Fernwood Shop' }] } }) }));

beforeEach(() => {
  newDesktop();
  resetNav();
});
afterEach(unmountAll);

const frame = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

describe('the way to another tab', () => {
  it('asks for it in the address', async () => {
    const show = await hook(useShowAgentTab);
    show.current('trials');
    expect(nav.setParams.mock.calls).toEqual([[{ tab: 'trials' }]]);
  });

  // The tab was changed by hand since: the address still says the one asked for, and setting it again changes nothing.
  it('clears it first when the address already says that tab', async () => {
    nav.params = { tab: 'trials' };
    const show = await hook(useShowAgentTab);
    show.current('trials');
    await frame();
    expect(nav.setParams.mock.calls).toEqual([[{ tab: undefined }], [{ tab: 'trials' }]]);
  });
});

describe('the names the Overview shows', () => {
  it('names a session by its name or summary, else as asked', async () => {
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1', name: '', summary: 'Basket total' }] }];
    const name = await hook(useSessionName);
    expect([name.current('s1', 'a session'), name.current('gone', 'a session')]).toEqual(['Basket total', 'a session']);
  });

  it('names a project, none for another', async () => {
    const name = await hook(useProjectName);
    expect([name.current('p'), name.current(null)]).toEqual(['Fernwood Shop', '']);
  });

  it('names an account once the computer said it, and asks nothing for Automatic', async () => {
    computer({ 'get-claude-accounts': () => ({ accounts: [{ id: '/x', label: 'Work' }] }) });
    const none = await hook(() => useAccountLabel(''));
    expect(none.current).toBe('');
    expect(asked('get-claude-accounts')).toEqual([]);
    const work = await hook(() => useAccountLabel('/x'));
    expect(work.current).toBe('Work');
  });

  it('opens a session', () => {
    openSession('s1');
    expect(nav.push).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
  });
});
