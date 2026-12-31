// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { useNewAgent } from '@/agents/useNewAgent';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(newDesktop);
afterEach(unmountAll);

const place = { off: false, projectId: 'p', trackId: undefined, projectPath: '/demo/shop', runtime: null };
const mount = (asking?: string | null, over: object = {}) => hook(() => useNewAgent(asking, { ...place, ...over }));
const failing = (message: string) => () => {
  throw new Error(message);
};

describe('the agent of New session', () => {
  it("is the place's default when nobody asked for one, checked before the start", async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: { t1: 'a2' } });
    const state = await mount(undefined, { trackId: 't1' });
    expect(state.current.agent?.id).toBe('a2');
    expect(state.current.options).toEqual({ agentProfileId: 'a2' });
    expect(state.current.blocked).toBe(false);
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a2', projectId: 'p', projectPath: '/demo/shop', cli: null, readOnly: false }]]);
  });

  it.each(['claude', 'codex', 'opencode'])('is checked on the CLI picked by hand: %s', async (runtime) => {
    await mount('a1', { runtime, projectId: undefined });
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a1', projectId: null, projectPath: '/demo/shop', cli: runtime, readOnly: false }]]);
  });

  it('is none when none was asked, whatever the default is', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    const state = await mount(null);
    expect(state.current).toMatchObject({ agent: null, options: null, blocked: false, gone: false, failed: null });
    expect(asked('check-agent-start')).toEqual([]);
  });

  it.each([
    ['a resume', { off: true }],
    ['a plain terminal', { runtime: 'terminal' }],
  ])('is not offered for %s', async (_name, over) => {
    const state = await mount('a1', over);
    expect(state.current).toMatchObject({ agents: [], agent: null, options: null, blocked: false });
  });

  it('holds the start while the asked one is gone, until another or none is chosen', async () => {
    const state = await mount('removed');
    expect(state.current).toMatchObject({ gone: true, blocked: true, options: null });
    await act(async () => state.current.choose(null));
    await settle();
    expect(state.current).toMatchObject({ gone: false, blocked: false });
  });

  it('holds the start on a refusal, and asks again when read only is turned on', async () => {
    desktop.answers['check-agent-start'] = (params) => (params[0].readOnly ? { ok: true, cli: 'claude', billing: 'subscription', problems: [], notes: [] } : { ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'No login' }], notes: [] });
    const state = await mount('a1');
    expect(state.current.blocked).toBe(true);
    await act(async () => state.current.setReadOnly(true));
    await settle();
    expect(state.current.blocked).toBe(false);
    expect(state.current.options).toEqual({ agentProfileId: 'a1', agentReadOnly: true });
  });

  it("holds the start when the check is the computer's error", async () => {
    desktop.answers['check-agent-start'] = () => ({ error: 'This agent cannot be used.' });
    expect((await mount('a1')).current.blocked).toBe(true);
  });

  it('says why the check could not be read, and leaves the refusal to the computer', async () => {
    desktop.answers['check-agent-start'] = failing('Timed out');
    const state = await mount('a1');
    expect(state.current.failed).toBe('Timed out');
    expect(state.current.blocked).toBe(false);
  });

  it('holds the start while the chosen one cannot be looked up, and says why', async () => {
    desktop.answers['get-agents'] = failing('Connection lost');
    const state = await mount('a1');
    expect(state.current.failed).toBe('Connection lost');
    expect(state.current.blocked).toBe(true);
  });

  it('holds the start when the default agent cannot be read, until the user says none', async () => {
    desktop.answers['get-agent-defaults'] = failing('Timed out');
    const state = await mount();
    expect(state.current.failed).toBe('Timed out');
    expect(state.current.blocked).toBe(true);
    await act(async () => state.current.choose(null));
    await settle();
    expect(state.current).toMatchObject({ failed: null, blocked: false });
  });

  it('does not hold the start of a computer without agents', async () => {
    desktop.methods.clear();
    const state = await mount('a1');
    expect(state.current).toMatchObject({ agents: [], blocked: false, gone: false, failed: null });
  });
});
