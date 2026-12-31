// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, nav, profile, resetNav } from '@/agents/testing/roster-words';
import { SessionsTab } from '@/components/agents/roster/SessionsTab';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'Tidewater API' }] } }) }));

const session = (sessionId: string, over: object = {}) => ({ sessionId, title: sessionId, cli: 'claude', model: 'opus', revision: 1, how: 'started', fromSessionId: null, projectId: 'p', startedAt: new Date().toISOString(), running: false, attention: false, ...over });
const tab = () => show(<SessionsTab profile={profile()} row={undefined} reload={() => {}} />);
const results = [{ revision: 2, sessions: 3, files: 4, merged: 1, closed: 0, cost: 1.5, unpriced: false }];

beforeEach(() => {
  newDesktop();
  resetNav();
});
afterEach(unmountAll);

describe('the Sessions tab', () => {
  it('shows what each version did and every session, a page at a time', async () => {
    desktop.state.live = { s2: { busy: true } };
    computer({
      'get-agent-results': () => results,
      'get-agent-sessions': ([, offset]) =>
        offset === 0 ? { rows: [session('s1', { running: true, attention: true }), session('s2', { running: true }), session('s3', { running: true, how: 'scheduled' }), session('s4', { title: '', cli: null, how: 'asked', fromSessionId: 's1' })], total: 5 } : { rows: [session('s5', { title: 'Oldest' })], total: 5 },
    });
    const screen = await tab();
    const texts = textsOf(screen);
    expect(texts).toEqual(expect.arrayContaining(['Results', 'Version 2', 'Sessions of this agent (5)', 'New session']));
    expect(texts.join('\n')).toContain('$1.50');
    for (const start of ['Needs input · Claude Code · Tidewater API · started by you', 'Working · ', 'Open · Claude Code · Tidewater API · schedule', 'Tidewater API · asked from “another session”']) expect(texts.some((text) => text.startsWith(start))).toBe(true);
    await pressText(screen, 's1');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/session/[id]', params: { id: 's1' } });
    await pressText(screen, 'Show more');
    await settle();
    expect(asked('get-agent-sessions')).toEqual([
      ['a1', 0],
      ['a1', 4],
    ]);
    expect(textsOf(screen)).toContain('Oldest');
    expect(textsOf(screen)).not.toContain('Show more');
    desktop.state.live = {};
  });

  it('says there is none, and no Results without any', async () => {
    computer({ 'get-agent-results': () => [], 'get-agent-sessions': () => ({ rows: [], total: 0 }) });
    const texts = textsOf(await tab());
    expect(texts).toEqual(expect.arrayContaining(['Sessions of this agent (0)', 'No session yet. New session starts one with this agent.']));
    expect(texts).not.toContain('Results');
  });

  it('says why they could not be read, turns while reading, and says offline', async () => {
    computer({ 'get-agent-sessions': () => ({ error: 'Busy.' }) });
    expect(textsOf(await tab())).toContain('Busy.');
    newDesktop();
    computer({ 'get-agent-sessions': () => new Promise(() => {}) });
    expect((await tab()).container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    newDesktop();
    computer({ 'get-agent-sessions': () => ({ rows: [], total: 0 }) });
    desktop.state.status = { state: 'offline' };
    const texts = textsOf(await tab());
    expect(texts).toContain('The computer is not connected.');
    expect(texts).not.toContain('No session yet. New session starts one with this agent.');
  });
});
