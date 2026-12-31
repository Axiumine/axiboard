// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { useOpenCase, closeCase } from '@/agents/away/case-store';
import { takeHandoff } from '@/agents/handoff';
import { asked, desktop, hook, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { dialogs, goOffline, later, press, tap, tapTwice, watchAlerts, words } from '@/agents/testing/quality-away';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { ContinueAt } from '../ContinueAt';
import { SaveAsTrialButton } from '../SaveAsTrialButton';
import { SendBackMark } from '../SendBackMark';
import { useAwayExtra } from '../useAwayExtra';

const mockPush = jest.fn();
let mockOwnWindow: string | null = null;
jest.mock('@/shell/own-window', () => ({
  get OWN_WINDOW() {
    return mockOwnWindow;
  },
}));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const failed = { url: 'https://example.test/pr/7', number: 7, checks: 'FAILURE', state: 'OPEN' };
const draft = { name: 'Turned down', request: 'r', projectId: 'p', folder: '/demo/shop', commit: 'HEAD', expectations: [] };

beforeEach(() => {
  newDesktop();
  closeCase();
  takeHandoff('trialDraft');
  mockPush.mockClear();
  mockOwnWindow = null;
  watchAlerts();
  ['send-back-pull-request', 'get-session-pull-requests', 'get-continue-at', 'continue-at-reset', 'cancel-session-wait', 'draft-agent-trial', 'get-agent-profiles'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-session-pull-requests': () => ({ bySession: { s1: [failed] } }),
    'get-projects': () => [{ sessions: [{ sessionId: 's1', agentName: 'Builder' }] }],
    'send-back-pull-request': () => true,
    'continue-at-reset': () => true,
    'cancel-session-wait': () => true,
    'get-agent-profiles': () => [
      { id: 'a1', name: 'Reviewer', status: 'active' },
      { id: 'a2', name: 'Old one', status: 'archived' },
    ],
    'draft-agent-trial': () => draft,
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('Send back', () => {
  const label = 'Send back to Builder: the failed checks of #7 and its comments go to the session that wrote the code';

  it('sends the session and the pull request once, however many taps, and says it went', async () => {
    const sent = later();
    desktop.answers['send-back-pull-request'] = sent.wait;
    const screen = await show(<SendBackMark sessionId="s1" />);
    await tapTwice(screen, label);
    expect(words(screen)).toContain('Sending…');
    expect(await tap(screen, label)).toBe(false);
    expect(asked('send-back-pull-request')).toEqual([['s1', failed.url]]);
    await sent.answer(true);
    expect(dialogs.map((one) => one.title)).toEqual([AWAY_WORDS.sent]);
    expect(words(screen)).toContain('Send back');
  });

  it('says why it was not sent, and can be tried again', async () => {
    desktop.answers['send-back-pull-request'] = () => ({ error: 'The session may use the screen' });
    const screen = await show(<SendBackMark sessionId="s1" />);
    await press(screen, label);
    await press(screen, label);
    expect(dialogs.map((one) => one.message)).toEqual(['The session may use the screen', 'The session may use the screen']);
  });

  it.each([
    ['an older computer', () => desktop.methods.delete('send-back-pull-request')],
    ['a computer that is away', goOffline],
    ['checks that passed', () => (desktop.answers['get-session-pull-requests'] = () => ({ bySession: { s1: [{ ...failed, checks: 'SUCCESS' }] } }))],
    ['a session of no agent', () => (desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1' }] }])],
  ])('is not there with %s', async (_name, arrange) => {
    arrange();
    expect(words(await show(<SendBackMark sessionId="s1" />))).toBe('');
  });

  it("is a row of the session's menu when there is something to send, and none else", async () => {
    const extra = await hook(() => useAwayExtra({ sessionId: 's1' } as never));
    expect(extra.current.options).toMatchObject([{ label: 'Send back to Builder', hint: '#7' }]);
    const none = await hook(() => useAwayExtra(null));
    expect(none.current.options).toEqual([]);
  });
});

describe('Continue at the reset', () => {
  const resetsAt = new Date(2026, 0, 1, 16, 10).getTime();

  it('asks to continue, and cancels the wait once there is one', async () => {
    desktop.answers['get-continue-at'] = () => ({ resetsAt, waitId: null });
    await press(await show(<ContinueAt sessionId="s1" />), 'Continue at 16:10');
    expect(asked('continue-at-reset')).toEqual([['s1']]);
    await unmountAll();
    newDesktopReads();
    desktop.answers['get-continue-at'] = () => ({ resetsAt, waitId: 'w1' });
    await press(await show(<ContinueAt sessionId="s2" />), 'Continues at 16:10. Cancel');
    expect(asked('cancel-session-wait')).toEqual([['w1']]);
    expect(asked('continue-at-reset')).toHaveLength(1);
  });

  it('takes one tap at a time', async () => {
    const sent = later();
    desktop.answers['get-continue-at'] = () => ({ resetsAt, waitId: null });
    desktop.answers['continue-at-reset'] = sent.wait;
    const screen = await show(<ContinueAt sessionId="s1" />);
    await press(screen, 'Continue at 16:10');
    expect(await tap(screen, 'Continue at 16:10')).toBe(false);
    await sent.answer(true);
  });

  it.each([
    ['the usage is not full', { resetsAt: null, waitId: null }],
    ['the computer says nothing', null],
  ])('is not there when %s', async (_name, answer) => {
    desktop.answers['get-continue-at'] = () => answer;
    expect(words(await show(<ContinueAt sessionId="s1" />))).toBe('');
  });
});

/** A second screen of the same file starts with nothing read. */
function newDesktopReads(): void {
  jest.requireActual<typeof import('@/remote/query')>('@/remote/query').queryClient.clear();
}

describe('Save as a trial', () => {
  const request = { projectId: 'p', folder: '/demo/shop', head: 'night/r', base: '', title: 'x'.repeat(5000) };
  const open = async () => {
    const screen = await show(<SaveAsTrialButton request={request} />);
    await press(screen, TRIAL_WORDS.saveAs);
    return screen;
  };

  it('offers the active agents, sends no empty field, and puts the draft in the form of the one picked', async () => {
    const screen = await open();
    expect(words(screen)).not.toContain('Old one');
    expect(asked('draft-agent-trial')).toEqual([]);
    await press(screen, 'Reviewer');
    expect(asked('draft-agent-trial')).toEqual([[{ projectId: 'p', folder: '/demo/shop', head: 'night/r', title: 'x'.repeat(4096) }]]);
    expect(useOpenCase.getState().open).toMatchObject({ agentId: 'a1', draft });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'trials' } });
    expect(asked('save-agent-trial')).toEqual([]);
  });

  it('keeps a case being written until the user gives it up', async () => {
    const { openCase } = jest.requireActual<typeof import('@/agents/away/case-store')>('@/agents/away/case-store');
    await act(async () => openCase('a9', { ...draft, name: 'Mine' }));
    await press(await open(), 'Reviewer');
    expect(useOpenCase.getState().open?.agentId).toBe('a9');
    expect(mockPush).not.toHaveBeenCalled();
    expect(dialogs.at(-1)?.title).toBe(TRIAL_WORDS.discardOther);
  });

  it('hands the draft to the main window from a window of its own', async () => {
    mockOwnWindow = 'session:s1';
    await press(await open(), 'Reviewer');
    expect(useOpenCase.getState().open).toBeNull();
    expect(takeHandoff('trialDraft')).toEqual({ profileId: 'a1', draft });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'trials' } });
  });

  it('says there is no agent, or why the draft was not made, and opens nothing', async () => {
    desktop.answers['get-agent-profiles'] = () => [];
    await open();
    expect(dialogs.at(-1)?.title).toBe(TRIAL_WORDS.noAgentForTrial);
    await unmountAll();
    desktop.answers['get-agent-profiles'] = () => [{ id: 'a1', name: 'Reviewer', status: 'active' }];
    desktop.answers['draft-agent-trial'] = () => ({ error: 'No commit' });
    await press(await open(), 'Reviewer');
    expect(dialogs.at(-1)?.message).toBe('No commit');
    expect(useOpenCase.getState().open).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('is off while the computer is away, and not there for an older one', async () => {
    goOffline();
    expect(words(await show(<SaveAsTrialButton request={request} />))).toBe('');
    await unmountAll();
    desktop.state.status = { state: 'online' };
    desktop.methods.delete('draft-agent-trial');
    expect(words(await show(<SaveAsTrialButton request={request} />))).toBe('');
  });
});
