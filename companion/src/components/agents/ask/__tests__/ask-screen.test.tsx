// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { agentKey } from '@/agents/api';
import { putHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { blur, field, held, isOff, labelled, type } from '@/agents/testing/screens';
import { againstComputer } from '@/agents/testing/screens-checks';
import { queryClient } from '@/remote/query';
import { AskScreen } from '../AskScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockTitles: string[] = [];
let mockOnComputer = false;
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockRouter.push(to), replace: (to: unknown) => mockRouter.replace(to), back: () => mockRouter.back(), navigate: jest.fn() },
  Stack: { Screen: ({ options }: { options: { title: string } }) => (mockTitles.push(options.title), null) },
}));
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
  DEVICE: 'phone',
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));

const row = (id: string, over: object = {}) => ({ id, name: `Agent ${id}`, cli: 'claude', model: '', claudeConfigDir: '', status: 'active', approved: true, icon: 'search', color: 'blue', ...over });
const tree = {
  projects: [
    { id: 'z', name: 'Tidewater API', root: '/demo/api', tracks: [] },
    { id: 'p', name: 'Fernwood Shop', root: '/demo/shop', tracks: [], folders: [] },
    { id: 'd', name: 'Attic', root: '/demo/attic', status: 'done', tracks: [] },
  ],
};
const folders = [{ folder: 'f', projectPath: '/demo/shop', sessions: [{ sessionId: 's1', projectPath: '/demo/shop/checkout', projectId: 'p', trackId: 't1', runtime: 'claude' }] }];
const previewOf =
  (over: object = {}) =>
  (params: any[]) => ({ selection: params[0].selection.replace('hunter2', '***'), masked: params[0].selection.includes('hunter2') ? 1 : 0, provider: 'Anthropic', fromProvider: params[0].fromSessionId ? 'OpenAI' : null, fromTitle: 'Fix the basket', canRead: !!params[0].fromSessionId, ...over });

let profiles: object[];
const alerts = () => jest.mocked(Alert.alert).mock.calls;
/** Presses the button of the alert that is up. */
const answerAlert = async (label: string) => {
  await act(async () =>
    alerts()
      .at(-1)![2]!
      .find((button) => button.text === label)!
      .onPress?.(),
  );
  await settle();
};

beforeEach(() => {
  newDesktop();
  mockOnComputer = false;
  mockTitles.length = 0;
  Object.values(mockRouter).forEach((mock) => mock.mockClear());
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  profiles = [row('a1', { name: 'Reviewer' }), row('a2', { name: 'Night triage', cli: 'codex' })];
  desktop.methods = new Set(['prepare-agent-ask', 'preview-agent-ask', 'get-agent-profiles', 'get-agent-experience', 'get-agent-actions', 'get-claude-accounts', 'get-folder-git-status', 'check-agent-start']);
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => profiles,
    'get-agent-experience': () => ({}),
    'get-agent-actions': () => [],
    'get-claude-accounts': () => ({ accounts: [] }),
    'get-folder-git-status': () => ({ branch: 'main' }),
    'get-project-tree': () => tree,
    'get-projects': () => folders,
    'get-effective-settings': () => ({ claudeConfigDir: 'work' }),
    'preview-agent-ask': previewOf(),
    'prepare-agent-ask': (params: any[]) => ({ options: { agentProfileId: params[0].profileId, agentHow: 'asked', runtime: 'claude', initialPrompt: `Question: ${params[0].question}\nmore`, agentReadOnly: params[0].readOnly }, masked: 0, provider: 'Anthropic', fileUsed: false }),
    'check-agent-start': () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [], notes: [] }),
    'launch-session': () => ({ sessionId: 'new1' }),
  });
});
afterEach(unmountAll);

describe('asking an agent', () => {
  it('says who gets the text, and starts with what was composed once the start is checked', async () => {
    const screen = await show(<AskScreen profileId="a1" />);
    expect(mockTitles.at(-1)).toBe('Ask Reviewer');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['The text goes to Anthropic.', 'Claude Code · default model · Automatic account']));
    expect(asked('preview-agent-ask')).toEqual([[{ profileId: 'a1', selection: '', fromSessionId: null }]]);
    expect(isOff(screen, 'Ask')).toBe(true);
    await type(screen, 'Your question', '  ');
    expect(isOff(screen, 'Ask')).toBe(true);
    await type(screen, 'Your question', 'Why is it slow?');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')).toEqual([[{ profileId: 'a1', question: 'Why is it slow?', selection: '', fromSessionId: null, projectId: 'p', mayRead: false, readOnly: true }]]);
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: 'claude', readOnly: true, claudeConfigDir: 'work' }]]);
    expect(asked('launch-session')).toEqual([[{ mode: 'new', projectPath: '/demo/shop', projectId: 'p', options: { agentProfileId: 'a1', agentHow: 'asked', runtime: 'claude', initialPrompt: 'Question: Why is it slow?\nmore', agentReadOnly: true, worktree: false, sessionName: 'Why is it slow?' } }]]);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 'new1', tab: 'terminal' } });
    const { refused, checked } = againstComputer();
    expect(refused).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(['preview-agent-ask', 'prepare-agent-ask']));
  });

  it('keeps the ready question picked, and the read-only choice as set', async () => {
    const screen = await show(<AskScreen profileId="a1" />);
    await pressText(screen, 'Explain');
    await pressLabel(screen, 'Start it read-only');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')[0][0]).toMatchObject({ question: 'Explain this in five lines.', readOnly: false });
  });

  it('sends a second tap nowhere, and does not move a user who left meanwhile', async () => {
    const launch = held<unknown>();
    desktop.answers['launch-session'] = launch.answer;
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    await pressText(screen, 'Ask');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')).toHaveLength(1);
    expect(asked('launch-session')).toHaveLength(1);
    await unmountAll();
    await launch.give({ sessionId: 'late' });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(desktop.state.refreshLive).toHaveBeenCalled();
  });

  it.each([
    ['the question is refused', 'prepare-agent-ask', () => ({ error: 'This agent is paused.' }), 'This agent is paused.'],
    ['the session cannot be started', 'launch-session', () => ({ error: 'No CLI here.' }), 'No CLI here.'],
    ['nothing came back of the start', 'launch-session', () => ({}), 'Could not start the session'],
  ])('keeps the typed question when %s', async (_, method, answer, said) => {
    desktop.answers[method] = answer;
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why is it slow?');
    await pressText(screen, 'Ask');
    await settle();
    expect(textsOf(screen)).toContain(said);
    expect(field(screen, 'Your question')!.props.value).toBe('Why is it slow?');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(isOff(screen, 'Ask')).toBe(false);
  });

  it.each([
    ['a problem that stops it', () => ({ ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'Not approved.' }], notes: [] }), 'Not approved.'],
    ['a refusal of the check', () => ({ error: 'That agent is gone.' }), 'That agent is gone.'],
  ])('starts nothing on %s', async (_, check, said) => {
    desktop.answers['check-agent-start'] = check;
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    await pressText(screen, 'Ask');
    await settle();
    expect(alerts().at(-1)![1]).toBe(said);
    expect(asked('launch-session')).toEqual([]);
  });

  it('asks before a start with a warning, and starts only on Start anyway', async () => {
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'usage', problems: [{ level: 'warn', code: 'w', text: 'Billed by use.' }], notes: ['A note.'] });
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    await pressText(screen, 'Ask');
    await settle();
    expect(alerts().at(-1)![1]).toBe('Billed by use.\n\nA note.');
    expect(asked('launch-session')).toEqual([]);
    await answerAlert('Cancel');
    expect(asked('launch-session')).toEqual([]);
    await pressText(screen, 'Ask');
    await settle();
    await answerAlert('Start anyway');
    expect(asked('launch-session')).toHaveLength(1);
  });
});

describe('asking about a selected text', () => {
  it('shows and sends it masked, and nothing before the computer has masked it', async () => {
    const preview = held<unknown>();
    desktop.answers['preview-agent-ask'] = preview.answer;
    putHandoff('ask', { selection: 'key hunter2', question: 'Safe?' });
    const screen = await show(<AskScreen profileId="a1" />);
    expect(field(screen, 'Selected text, you can edit it')!.props).toMatchObject({ value: '', editable: false });
    expect(isOff(screen, 'Ask')).toBe(true);
    await preview.give(previewOf()([{ selection: 'key hunter2', fromSessionId: null }]));
    expect(field(screen, 'Selected text, you can edit it')!.props.value).toBe('key ***');
    expect(textsOf(screen)).toContain('1 secret was masked.');
    expect(field(screen, 'Your question')!.props.value).toBe('Safe?');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')[0][0]).toMatchObject({ selection: 'key ***', mayRead: false });
    expect(againstComputer().refused).toEqual([]);
  });

  it('masks again what is typed in the box', async () => {
    desktop.answers['preview-agent-ask'] = previewOf();
    putHandoff('ask', { selection: 'plain' });
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Selected text, you can edit it', 'plain and hunter2');
    await blur(screen, 'Selected text, you can edit it');
    expect(field(screen, 'Selected text, you can edit it')!.props.value).toBe('plain and ***');
    await blur(screen, 'Selected text, you can edit it');
    expect(textsOf(screen)).toContain('1 secret was masked.');
  });

  it('says when masking it again failed', async () => {
    putHandoff('ask', { selection: 'plain' });
    const screen = await show(<AskScreen profileId="a1" />);
    desktop.answers['preview-agent-ask'] = () => ({ error: 'Too long.' });
    await blur(screen, 'Selected text, you can edit it');
    expect(textsOf(screen)).toContain('Too long.');
    desktop.answers['preview-agent-ask'] = previewOf();
    await pressText(screen, 'Try again');
    await settle();
    expect(textsOf(screen)).not.toContain('Too long.');
  });
});

describe('asking about a session', () => {
  it('starts where the session works, reading it only while that is on', async () => {
    const screen = await show(<AskScreen profileId="a1" sessionId="s1" />);
    expect(asked('get-projects')).toEqual([[true]]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['This session: Fix the basket', 'The text goes to Anthropic: this session uses OpenAI.']));
    await pressLabel(screen, 'It can read this session');
    expect(textsOf(screen)).toContain('The agent will not read it: it gets only your question.');
    await pressLabel(screen, 'It can read this session');
    await type(screen, 'Your question', 'Is it right?');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')[0][0]).toMatchObject({ fromSessionId: 's1', projectId: 'p', mayRead: true });
    expect(asked('launch-session')[0][0]).toMatchObject({ projectPath: '/demo/shop/checkout', projectId: 'p', trackId: 't1' });
  });

  it('says that a session which is no longer there is why nothing can be asked', async () => {
    const screen = await show(<AskScreen profileId="a1" sessionId="gone" />);
    expect(textsOf(screen)).toContain('This session is no longer there.');
    await type(screen, 'Your question', 'Why?');
    expect(isOff(screen, 'Ask')).toBe(true);
  });
});

describe('the choice of the agent', () => {
  it('keeps what was typed, and says nothing of the agent left behind', async () => {
    desktop.answers['prepare-agent-ask'] = () => ({ error: 'Reviewer cannot.' });
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    await pressText(screen, 'Ask');
    await settle();
    const preview = held<unknown>();
    desktop.answers['preview-agent-ask'] = preview.answer;
    await pressText(screen, 'Change');
    await pressText(screen, 'Night triage');
    await settle();
    expect(mockTitles.at(-1)).toBe('Ask Night triage');
    expect(textsOf(screen)).not.toContain('Reviewer cannot.');
    // Nothing is sent, and no destination said, until its own is read.
    expect(textsOf(screen)).not.toContain('The text goes to Anthropic.');
    expect(isOff(screen, 'Ask')).toBe(true);
    expect(field(screen, 'Your question')!.props.value).toBe('Why?');
    await preview.give(previewOf({ provider: 'OpenAI' })([{ selection: '', fromSessionId: null }]));
    expect(textsOf(screen)).toContain('The text goes to OpenAI.');
  });

  it('asks who gets the text again when the agent changes on the computer', async () => {
    const screen = await show(<AskScreen profileId="a1" />);
    profiles = [row('a1', { name: 'Reviewer', cli: 'codex', model: 'mini' })];
    desktop.answers['preview-agent-ask'] = previewOf({ provider: 'OpenAI' });
    await act(async () => queryClient.invalidateQueries({ queryKey: agentKey('get-agent-profiles') }));
    await settle();
    expect(textsOf(screen)).toContain('The text goes to OpenAI.');
    expect(textsOf(screen)).not.toContain('Change');
  });

  it('keeps the form and its words while who knows the files is read again', async () => {
    const screen = await show(<AskScreen profileId="a1" sessionId="s1" />);
    await type(screen, 'Your question', 'Why?');
    desktop.answers['get-agent-experience'] = held<unknown>().answer;
    await act(async () => {
      void queryClient.resetQueries({ queryKey: agentKey('get-agent-experience') });
    });
    await settle();
    expect(field(screen, 'Your question')!.props.value).toBe('Why?');
  });

  it('does not swap an agent that cannot start for another one', async () => {
    profiles = [row('a1', { name: 'Reviewer', approved: false }), row('a2', { name: 'Night triage' })];
    await show(<AskScreen profileId="a1" />);
    expect(mockTitles.at(-1)).toBe('Ask Reviewer');
  });

  it('says that no agent can start yet', async () => {
    profiles = [row('a1', { status: 'archived' })];
    expect(textsOf(await show(<AskScreen />))).toEqual(['No agent can start a session yet. Create or approve one in the Agents tab.']);
  });

  it("fills an action's question with the project and its branch, and keeps it for another agent", async () => {
    desktop.answers['get-agent-actions'] = (params) =>
      params[0] === 'a1'
        ? [
            { id: 'x', profileId: 'a1', name: 'Check', prompt: 'Check {{selection}} of {{project}} on {{branch}}', opens: 'ask', shortcut: '', sortOrder: 0 },
            { id: 'y', profileId: 'a1', name: 'Build', prompt: 'b', opens: 'session', shortcut: '', sortOrder: 1 },
          ]
        : [];
    const screen = await show(<AskScreen profileId="a1" actionId="x" />);
    const filled = 'Check {{selection}} of Fernwood Shop on main';
    expect(field(screen, 'Your question')!.props.value).toBe(filled);
    // An action that opens a session is not asked.
    expect(textsOf(screen)).not.toContain('Build');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')[0][0]).toMatchObject({ actionId: 'x', question: filled });
    await pressText(screen, 'Change');
    await pressText(screen, 'Night triage');
    await settle();
    expect(field(screen, 'Your question')!.props.value).toBe(filled);
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask').at(-1)![0]).not.toHaveProperty('actionId');
  });

  it('offers the projects a session can start in, by name, and says when there is none', async () => {
    const screen = await show(<AskScreen profileId="a1" />);
    expect(labelled(screen, 'Project: Fernwood Shop')).toBeDefined();
    await pressLabel(screen, 'Project: Fernwood Shop');
    expect(textsOf(screen)).not.toContain('Attic');
    await pressText(screen, 'Tidewater API');
    await type(screen, 'Your question', 'Why?');
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('prepare-agent-ask')[0][0]).toMatchObject({ projectId: 'z' });
    await unmountAll();
    desktop.answers['get-project-tree'] = () => ({ projects: [] });
    expect(textsOf(await show(<AskScreen profileId="a1" />))).toContain('Add a project first: a session starts in a project.');
  });
});

describe('a computer that is away or older', () => {
  it('says it is not connected, then shows the form, and keeps it when the connection drops', async () => {
    desktop.state.status = { state: 'offline' };
    const screen = await show(<AskScreen profileId="a1" />);
    expect(textsOf(screen)).toContain('The computer is not connected.');
    expect(textsOf(screen)).not.toContain('This cannot be opened.');
    expect(request).not.toHaveBeenCalled();
    desktop.state.status = { state: 'online' };
    await screen.again(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    desktop.state.status = { state: 'offline' };
    await screen.again(<AskScreen profileId="a1" />);
    expect(field(screen, 'Your question')!.props.value).toBe('Why?');
    expect(textsOf(screen)).toContain('The computer is not connected.');
    expect(isOff(screen, 'Ask')).toBe(true);
  });

  it('offers nothing with a computer that cannot be asked, and asks it nothing', async () => {
    desktop.methods = new Set(['get-agents']);
    const screen = await show(<AskScreen profileId="a1" />);
    expect(textsOf(screen)).toEqual(['Ask an agent', 'This cannot be opened.']);
    expect(request.mock.calls.map(([method]) => method)).not.toContain('preview-agent-ask');
  });

  it('says why the agents could not be read, and reads them again', async () => {
    desktop.answers['get-agent-profiles'] = () => {
      throw new Error('Connection lost');
    };
    const screen = await show(<AskScreen profileId="a1" />);
    expect(textsOf(screen)).toContain('Connection lost');
    desktop.answers['get-agent-profiles'] = () => profiles;
    await pressText(screen, 'Try again');
    await settle();
    expect(mockTitles.at(-1)).toBe('Ask Reviewer');
  });

  it('leaves on Cancel', async () => {
    await pressText(await show(<AskScreen profileId="a1" />), 'Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe('in Axiboard Remote', () => {
  it('asks on Cmd or Ctrl with Enter, not on Enter alone', async () => {
    mockOnComputer = true;
    const screen = await show(<AskScreen profileId="a1" />);
    await type(screen, 'Your question', 'Why?');
    const key = async (nativeEvent: object) => {
      await act(async () => field(screen, 'Your question')!.props.onKeyPress({ nativeEvent }));
      await settle();
    };
    await key({ key: 'Enter' });
    await key({ key: 'a', ctrlKey: true });
    expect(asked('prepare-agent-ask')).toEqual([]);
    await key({ key: 'Enter', metaKey: true });
    expect(asked('prepare-agent-ask')).toHaveLength(1);
  });
});
