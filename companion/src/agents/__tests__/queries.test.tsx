// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { useAgentCheck, useAgentDefaults, useAgentPage, useAgents, useHasAgents } from '@/agents/queries';
import { agent, asked, desktop, hook, newDesktop, request, settle, unmountAll } from '@/agents/testing/desktop';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(newDesktop);
afterEach(unmountAll);

const sessions = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ sessionId: `s${from + i}` }));
const start = { profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: null, readOnly: false };

describe('a computer without agents', () => {
  it('is asked nothing about them', async () => {
    desktop.methods.clear();
    const all = await hook(() => ({ has: useHasAgents(), list: useAgents(), page: useAgentPage('a1'), defaults: useAgentDefaults('p'), check: useAgentCheck(start) }));
    expect(all.current.has).toBe(false);
    expect(all.current.list).toEqual({ agents: [], supported: false, read: false, loading: false, error: null });
    expect(all.current.defaults).toEqual({ defaults: undefined, loading: false, error: null });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('a computer that is not connected', () => {
  it('is asked nothing either', async () => {
    desktop.state.status = { state: 'offline' };
    await hook(() => [useAgents(), useAgentPage('a1'), useAgentDefaults('p'), useAgentCheck(start)]);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the list of the agents', () => {
  it('is what the computer answers', async () => {
    const list = await hook(useAgents);
    expect(list.current.read).toBe(true);
    expect(list.current.agents.map((a) => a.name)).toEqual(['Reviewer', 'Night triage']);
  });
});

describe("an agent's page", () => {
  const page = (total: number, perPage: number) => (params: any[]) => ({ agent: agent(params[0]), total, sessions: sessions(params[1], Math.min(perPage, total - params[1])) });

  it('asks each next page from where the read ones end, until all are read', async () => {
    desktop.answers['get-agent-page'] = page(3, 2);
    const read = await hook(() => useAgentPage('a1'));
    expect(read.current.hasNextPage).toBe(true);
    await act(async () => {
      await read.current.fetchNextPage();
    });
    await settle();
    expect(asked('get-agent-page')).toEqual([
      ['a1', 0],
      ['a1', 2],
    ]);
    expect(read.current.hasNextPage).toBe(false);
  });

  it('stops at an empty page even when the total says more', async () => {
    desktop.answers['get-agent-page'] = () => ({ agent: agent('a1'), total: 9, sessions: [] });
    const read = await hook(() => useAgentPage('a1'));
    expect(read.current.hasNextPage).toBe(false);
  });

  it("is the computer's refusal as an error", async () => {
    desktop.answers['get-agent-page'] = () => ({ error: 'This agent cannot be used.' });
    const read = await hook(() => useAgentPage('a1'));
    expect(read.current.error?.message).toBe('This agent cannot be used.');
  });

  it('asks nothing without an id', async () => {
    await hook(() => useAgentPage(''));
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the defaults and the check', () => {
  it('give what could not be read, so a start does not go on as if there were no default', async () => {
    desktop.answers['get-agent-defaults'] = () => {
      throw new Error('Timed out');
    };
    const read = await hook(() => useAgentDefaults('p'));
    expect(read.current.error?.message).toBe('Timed out');
    expect(read.current.defaults).toBeUndefined();
  });

  it('send the start to check, and nothing while there is none', async () => {
    let what: typeof start | null = null;
    const read = await hook(() => useAgentCheck(what));
    expect(request).not.toHaveBeenCalled();
    what = start;
    await read.again();
    expect(asked('check-agent-start')).toEqual([[start]]);
    expect(read.current.check).toMatchObject({ ok: true });
  });
});
