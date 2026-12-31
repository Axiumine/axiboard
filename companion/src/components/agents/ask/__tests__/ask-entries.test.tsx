// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Clipboard from 'expo-clipboard';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { useAskMessageOptions } from '@/agents/ask/useAskMessageOptions';
import { clearHandoffs, takeHandoff } from '@/agents/handoff';
import { asked, desktop, hook, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { held } from '@/agents/testing/screens';
import { againstComputer } from '@/agents/testing/screens-checks';
import type { Session } from '@/sessions/model';
import { getDraft, useDrafts } from '@/sessions/drafts';
import { AskAgentButton } from '../AskAgentButton';
import { AskReturn } from '../AskReturn';
import { AskSelectionButton } from '../AskSelectionButton';
import { useAskExtra } from '../useAskExtra';

const mockRouter = { push: jest.fn() };
let mockSelected = '';
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockRouter.push(to) } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@/agents/actions/selection', () => ({ currentSelection: () => mockSelected }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const row = (id: string, name: string, over: object = {}) => ({ id, name, status: 'active', approved: true, callable: false, ...over });

beforeEach(() => {
  newDesktop();
  clearHandoffs();
  useDrafts.setState({ bySession: {} });
  mockSelected = '';
  mockRouter.push.mockClear();
  jest.mocked(Clipboard.setStringAsync).mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  desktop.methods = new Set(['prepare-agent-ask', 'get-agent-profiles', 'get-agent-ask-origin', 'insert-agent-answer', 'insert-agent-request']);
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [row('a1', 'Reviewer', { callable: true }), row('a2', 'Paused', { status: 'paused', callable: true }), row('a3', 'New one', { approved: false }), row('a4', 'Night triage')],
    'get-agent-ask-origin': () => ({ sessionId: 's0', title: 'Fix the basket', canInsert: true }),
    'insert-agent-answer': () => ({ text: 'The answer.' }),
    'insert-agent-request': () => ({ text: 'Ask Reviewer.' }),
    'get-project-tree': () => ({
      projects: [
        { id: 'p', name: 'Fernwood Shop', root: '/demo', folders: [] },
        { id: 'q', name: 'Tidewater API', root: '/elsewhere', folders: [{ path: '/demo/api' }] },
        { id: 'w', name: 'lantern-infra', root: 'C:\\demo\\infra' },
      ],
    }),
  });
});
afterEach(unmountAll);

describe('the way back of an answer', () => {
  it('is not there for a session that was not born from Ask', async () => {
    desktop.answers['get-agent-ask-origin'] = () => null;
    expect(textsOf(await show(<AskReturn sessionId="s1" />))).toEqual([]);
  });

  it('puts the answer after what is being written in the other session, once, and sends nothing', async () => {
    const answer = held<unknown>();
    desktop.answers['insert-agent-answer'] = answer.answer;
    useDrafts.setState({ bySession: { s0: { text: 'Mine first', attachments: [] } } });
    const screen = await show(<AskReturn sessionId="s1" />);
    await pressText(screen, 'Insert in “Fix the basket”');
    await pressText(screen, 'Insert in “Fix the basket”');
    expect(asked('insert-agent-answer')).toEqual([['s1', 'copy']]);
    await answer.give({ text: 'The answer.' });
    expect(getDraft('s0').text).toBe('Mine first\nThe answer.');
    expect(textsOf(screen)).toEqual(['Put in the other session, not sent']);
    await pressText(screen, 'Put in the other session, not sent');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's0', tab: 'chat' } });
    expect(againstComputer().refused).toEqual([]);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2600));
    });
    expect(textsOf(screen)).toEqual(['Insert in “Fix the basket”']);
  }, 10_000);

  it('copies it where it cannot be inserted', async () => {
    desktop.answers['get-agent-ask-origin'] = () => ({ sessionId: 's0', title: 'Shell', canInsert: false });
    const screen = await show(<AskReturn sessionId="s1" />);
    await pressText(screen, 'Copy answer');
    await settle();
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('The answer.');
    expect(getDraft('s0').text).toBe('');
    expect(textsOf(screen)).toEqual(['Copied']);
    expect(await pressText(screen, 'Copied')).toBe(false);
  });

  it('puts nothing when the computer refuses, and can be tried again', async () => {
    desktop.answers['insert-agent-answer'] = () => ({ error: 'No answer yet.' });
    const screen = await show(<AskReturn sessionId="s1" />);
    await pressText(screen, 'Insert in “Fix the basket”');
    await settle();
    expect(Alert.alert).toHaveBeenCalledWith('That did not work', 'No answer yet.');
    expect(getDraft('s0').text).toBe('');
    await pressText(screen, 'Insert in “Fix the basket”');
    await settle();
    expect(asked('insert-agent-answer')).toHaveLength(2);
  });
});

const extra = {} as ReturnType<typeof useAskExtra>;
function Menu({ session }: { session: Session | null }) {
  const got = useAskExtra(session);
  useEffect(() => void Object.assign(extra, got));
  return <>{got.dialog}</>;
}
const session = (over: object = {}) => ({ sessionId: 's1', ...over }) as Session;
async function openMenu() {
  const screen = await show(<Menu session={session()} />);
  await act(async () => extra.options[0].onPress());
  await settle();
  return screen;
}

describe("Ask an agent in a session's menu", () => {
  it.each([
    ['a shell', session({ type: 'terminal' }), ['prepare-agent-ask']],
    ['no session', null, ['prepare-agent-ask']],
    ['an older computer', session(), []],
  ])('is not there for %s', async (_, of, methods) => {
    desktop.methods = new Set(methods);
    await show(<Menu session={of} />);
    expect(extra.options).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });

  it('asks an agent that can start about this session', async () => {
    const screen = await openMenu();
    expect(textsOf(screen)).toEqual(['Ask about this session', 'Reviewer', 'Night triage', 'Choose another…', 'Let this session ask…', 'Cancel']);
    await pressText(screen, 'Night triage');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/ask', params: { sessionId: 's1', profileId: 'a4' } });
  });

  it('puts the request to consult one in the composer of the session, not sent, once', async () => {
    const answer = held<unknown>();
    desktop.answers['insert-agent-request'] = answer.answer;
    const screen = await openMenu();
    await pressText(screen, 'Let this session ask…');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    // Only an agent that others may call.
    expect(textsOf(screen)).toEqual(['Let this session ask…', 'Reviewer', 'Cancel']);
    const press = () => pressText(screen, 'Reviewer');
    await press();
    await act(async () => extra.options[0].onPress());
    expect(asked('insert-agent-request')).toEqual([['s1', 'a1', 'copy']]);
    await answer.give({ text: 'Ask Reviewer.' });
    expect(getDraft('s1').text).toBe('Ask Reviewer.');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1', tab: 'chat' } });
    expect(againstComputer().refused).toEqual([]);
  });

  it('offers no consulting with a computer that cannot, and says why no agent is listed', async () => {
    desktop.methods.delete('insert-agent-request');
    let screen = await openMenu();
    expect(textsOf(screen)).not.toContain('Let this session ask…');
    await unmountAll();
    desktop.answers['get-agent-profiles'] = () => ({ error: 'Not now.' });
    screen = await openMenu();
    expect(textsOf(screen)).toEqual(['Ask about this session', 'Ask an agent…', 'Not now.', 'Cancel']);
    await unmountAll();
    desktop.state.status = { state: 'offline' };
    newOffline();
    screen = await openMenu();
    expect(textsOf(screen)).toContain('The computer is not connected.');
  });
});
/** The cache of the reads before is gone with the screens; the connection stays down. */
function newOffline() {
  desktop.state.status = { state: 'offline' };
}

describe('the other ways to Ask', () => {
  it("opens it from an agent's page, only with a computer that can", async () => {
    const screen = await show(<AskAgentButton profile={{ id: 'a1', name: 'Reviewer' } as never} />);
    await pressText(screen, 'Ask');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/ask', params: { profileId: 'a1' } });
    desktop.methods.clear();
    await unmountAll();
    expect(textsOf(await show(<AskAgentButton profile={{ id: 'a1', name: 'Reviewer' } as never} />))).toEqual([]);
  });

  it.each([
    ['/demo/readme.md', 'p'],
    // The longest path that holds it.
    ['/demo/api/routes.ts', 'q'],
    ['C:\\demo\\infra\\main.tf', 'w'],
  ])('asks about the selection of %s in the project that holds it', async (file, projectId) => {
    const screen = await show(<AskSelectionButton filePath={file} read={async () => 'const a = 1;'} />);
    await pressLabel(screen, 'Ask an agent about the selection');
    await settle();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/ask', params: { projectId } });
    expect(takeHandoff('ask')).toEqual({ selection: 'const a = 1;' });
  });

  it('asks nothing of a file with no selection, or whose selection cannot be read', async () => {
    let screen = await show(<AskSelectionButton filePath="/demo/a" read={() => undefined} />);
    await pressLabel(screen, 'Ask an agent about the selection');
    expect(Alert.alert).toHaveBeenLastCalledWith('Select text in the file first.');
    screen = await show(<AskSelectionButton filePath="/demo/a" read={async () => Promise.reject(new Error('Editor gone'))} />);
    await pressLabel(screen, 'Ask an agent about the selection');
    await settle();
    expect(Alert.alert).toHaveBeenLastCalledWith('Could not read the selection', 'Editor gone');
    expect(mockRouter.push).not.toHaveBeenCalled();
    desktop.methods.clear();
    await unmountAll();
    screen = await show(<AskSelectionButton filePath="/demo/a" read={() => undefined} />);
    expect(screen.container.queryAll((node) => node.props.accessibilityLabel === 'Ask an agent about the selection')).toEqual([]);
  });

  it('offers, on a message of the Chat, what is selected of it, else all of it', async () => {
    let session: string | null = 's1';
    const probe = await hook(() => useAskMessageOptions(session));
    const options = (text: string) => probe.current(text);
    expect(options('  ')).toEqual([]);
    options('The whole message')[0].onPress();
    expect(takeHandoff('ask')).toEqual({ selection: 'The whole message' });
    mockSelected = 'whole';
    const [option] = options('The whole message');
    // The selection is gone by the time the row is chosen.
    mockSelected = '';
    option.onPress();
    expect(takeHandoff('ask')).toEqual({ selection: 'whole' });
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/agents/ask', params: { sessionId: 's1' } });
    session = null;
    await probe.again();
    expect(options('words')).toEqual([]);
    desktop.methods.clear();
    session = 's1';
    await probe.again();
    expect(options('words')).toEqual([]);
  });
});
