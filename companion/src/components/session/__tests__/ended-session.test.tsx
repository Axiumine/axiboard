// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, hook, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { queryClient } from '@/remote/query';
import { NotRunningCard } from '../NotRunningCard';
import { useSessionData, wasTerminal } from '../useSessionData';

// A session that is over: a plain terminal, which the computer takes out of its list at once, and one it has nothing of.

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => ({
  ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection,
  onDesktopEvent: () => () => {},
}));

const row = (sessionId: string, type?: 'terminal') => ({ sessionId, type, summary: '', projectPath: '/work/demo', modified: '2026-01-01T00:00:00Z' });
let sessions: ReturnType<typeof row>[] = [];

const listAgain = async () => {
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['projects'] });
  });
  await settle();
};

beforeEach(() => {
  newDesktop();
  Object.assign(desktop.state, { live: {}, diffs: {} });
  sessions = [];
  desktop.answers['get-projects'] = () => [{ folder: 'demo', projectPath: '/work/demo', sessions }];
  desktop.answers['read-session-entries'] = () => ({ error: 'Session not found in cache' });
});
afterEach(unmountAll);

describe('a session that is over', () => {
  it('goes on being a terminal after the computer dropped it from its list', async () => {
    sessions = [row('t1', 'terminal')];
    const data = await hook(() => useSessionData('t1'));
    expect(data.current).toMatchObject({ isTerminal: true, gone: false });
    sessions = [];
    await listAgain();
    expect(data.current).toMatchObject({ isTerminal: true, gone: true, unsaved: false, session: { sessionId: 't1' } });
  });

  it('still says what it was on a page that shows it again', async () => {
    sessions = [row('t2', 'terminal')];
    await hook(() => useSessionData('t2'));
    await unmountAll();
    sessions = [];
    const again = await hook(() => useSessionData('t2'));
    expect(again.current).toMatchObject({ isTerminal: true, gone: true, unsaved: false, session: { sessionId: 't2' } });
    expect([wasTerminal('t2'), wasTerminal('x1')]).toEqual([true, false]);
  });

  it('has nothing to resume when the computer knows nothing of it', async () => {
    const data = await hook(() => useSessionData('x1'));
    expect(data.current).toMatchObject({ isTerminal: false, gone: false, unsaved: true });
  });

  it('can start again when the computer has what it was started with, which is asked only then', async () => {
    desktop.methods.add('get-session-launch');
    desktop.answers['get-session-launch'] = ([id]) => (id === 'x2' ? { runtime: 'codex', projectPath: '/work/demo', options: {} } : null);
    expect((await hook(() => useSessionData('x2'))).current).toMatchObject({ unsaved: true, startable: true });
    expect((await hook(() => useSessionData('x3'))).current).toMatchObject({ unsaved: true, startable: false });
    sessions = [row('a3')];
    await listAgain();
    expect((await hook(() => useSessionData('a3'))).current).toMatchObject({ unsaved: false, startable: false });
    expect(asked('get-session-launch')).toEqual([['x2'], ['x3']]);
  });

  it('can still be resumed when it is an agent session the list leaves out', async () => {
    desktop.answers['read-session-entries'] = () => ({ entries: [], cursor: 0 });
    const data = await hook(() => useSessionData('a1'));
    expect(data.current).toMatchObject({ isTerminal: false, unsaved: false });
  });

  it('keeps an agent session that closed as it was', async () => {
    sessions = [row('a2')];
    const data = await hook(() => useSessionData('a2'));
    expect(data.current).toMatchObject({ gone: false, unsaved: false, session: { sessionId: 'a2' } });
  });

  it('is offered no resume and no fork where neither can work', async () => {
    const nothing = jest.fn();
    const card = (over: { terminal: boolean; unsaved?: boolean; startable?: boolean }) => <NotRunningCard starting={false} onResume={nothing} onOptions={nothing} onFork={nothing} {...over} />;
    const renderer = await show(card({ terminal: false, unsaved: true }));
    expect(textsOf(renderer)).toEqual(['Nothing to resume', 'This session has no saved conversation to go on from. Start a new session.']);
    await renderer.again(card({ terminal: false, unsaved: true, startable: true }));
    expect(textsOf(renderer)).toEqual(['Ended before its first message', 'Start it again with the options and the first message it had.', 'Start again', 'Start again with options…']);
    await renderer.again(card({ terminal: true }));
    expect(textsOf(renderer)).toEqual(['This terminal has ended.']);
    await renderer.again(card({ terminal: false }));
    expect(textsOf(renderer)).toContain('Resume');
  });
});
