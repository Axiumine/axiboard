// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, flip, later, newerDesktop, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import NewSessionScreen from '@/app/new';

// New session with a computer that can make agents: "Runs with", the question before the start, and the agent's actions.

let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();
let mockForm: { runtime: string; values: Record<string, unknown>; onChange: (next: object) => void; without?: readonly string[] } | null = null;
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => jest.requireActual<typeof import('react')>('react').createElement('spacer', { accessibilityLabel: 'keyboard spacer' }) }));
jest.mock('expo-router', () => ({ router: { replace: (to: unknown) => mockReplace(to) }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams, useNavigation: () => ({}) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/open-session', () => ({ returnToProject: () => false }));
jest.mock('@/components/OptionsForm', () => ({
  OptionsForm: (props: typeof mockForm) => {
    mockForm = props;
    return null;
  },
}));
jest.mock('@/sessions/attachments', () => ({ prepareSharedImage: async (image: object) => image, uploadAttachment: async () => '' }));

const tree = {
  projects: [
    { id: 'p', name: 'Fernwood Shop', root: '/demo/shop', claudeConfigDir: '/demo/claude-shop', tracks: [{ id: 't1', name: 'Checkout', cwd: '/demo/shop/checkout' }] },
    { id: 'q', name: 'Tidewater API', root: '/demo/api' },
  ],
};
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  newerDesktop();
  mockParams = { agent: 'a1' };
  mockForm = null;
  mockReplace.mockClear();
  Object.assign(desktop.answers, {
    'get-projects': () => [],
    'get-project-tree': () => tree,
    'get-harnesses': () => [{ id: 'claude', label: 'Claude Code', enabled: true }],
    'get-effective-settings': () => ({ worktree: true, dangerouslySkipPermissions: true }),
    'get-folder-git-status': (params: unknown[]) => ({ branch: params[0] === '/demo/shop/checkout' ? 'fix/basket' : 'main' }),
    'launch-session': () => ({ sessionId: 's9' }),
  });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<NewSessionScreen />);
const specs = () => asked('launch-session').map(([one]) => one as Record<string, any>);

describe('"Runs with" in New session', () => {
  it("shows what the agent brings, the project's account over its own, and sends exactly that", async () => {
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(true);
    expect(mockForm!.values).toEqual({ worktree: true, dangerouslySkipPermissions: false, model: 'opus', permissionMode: 'plan', claudeConfigDir: '/demo/claude-shop' });
    expect(asked('check-agent-start').at(-1)).toEqual([{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: null, readOnly: false, claudeConfigDir: '/demo/claude-shop' }]);
    await tap(screen, 'Start');
    expect(specs()).toEqual([{ mode: 'new', projectPath: '/demo/shop', projectId: 'p', options: { ...mockForm!.values, runtime: 'claude', agentProfileId: 'a1' } }]);
  });

  it('names what was changed by hand, and drops a picked permission once read only is on', async () => {
    const screen = await open();
    await act(async () => mockForm!.onChange({ ...mockForm!.values, permissionMode: 'acceptEdits', model: 'sonnet' }));
    await settle();
    await tap(screen, 'Dangerous Skip');
    expect(mockForm!.values).toMatchObject({ dangerouslySkipPermissions: true, permissionMode: null });
    await act(async () => mockForm!.onChange({ ...mockForm!.values, permissionMode: 'acceptEdits' }));
    await settle();
    // A permission mode picked drops the skip.
    expect(mockForm!.values.dangerouslySkipPermissions).toBe(false);
    const sent = async () => {
      await tap(screen, 'Start');
      return specs().at(-1)!.options;
    };
    desktop.answers['launch-session'] = () => ({ error: 'no' });
    expect((await sent()).agentOverrides).toEqual({ model: 'sonnet', permissionMode: 'acceptEdits', dangerouslySkipPermissions: false });
    await flip(screen, 'Read only', true);
    expect(shows(screen, 'Read only: it is asked to change nothing.')).toBe(true);
    expect(shows(screen, 'Dangerous Skip')).toBe(false);
    expect(mockForm!.without).toContain('permissionMode');
    expect(asked('check-agent-start').at(-1)![0]).toMatchObject({ readOnly: true });
    const options = await sent();
    expect(options).toMatchObject({ agentReadOnly: true, permissionMode: 'plan', agentOverrides: { model: 'sonnet' } });
    expect(options.agentOverrides).toEqual({ model: 'sonnet' });
  });

  it('shows nothing and does not start until the projects, and so the account, are read', async () => {
    const wait = later();
    desktop.answers['get-project-tree'] = () => wait.promise;
    mockParams = { agent: 'a1', worktree: '/demo/shop.worktrees/fix', projectId: 'p' };
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(false);
    expect(await press(screen, 'Start')).toBe(false);
    await wait.give(tree);
    expect(shows(screen, 'Runs with')).toBe(true);
    expect(mockForm!.values.claudeConfigDir).toBe('/demo/claude-shop');
  });

  it('says why the agent could not be read, does not start, and reads it again', async () => {
    const read = desktop.answers['get-agent-profile'];
    desktop.answers['get-agent-profile'] = () => ({ error: 'The agent could not be read.' });
    const screen = await open();
    expect(shows(screen, 'The agent could not be read.')).toBe(true);
    expect(await press(screen, 'Start')).toBe(false);
    desktop.answers['get-agent-profile'] = read;
    await tap(screen, 'Try again');
    expect(shows(screen, 'Runs with')).toBe(true);
    await tap(screen, 'Start');
    expect(specs()).toHaveLength(1);
  });

  it('says an agent that was removed meanwhile is gone, and does not start', async () => {
    desktop.answers['get-agent-profile'] = () => null;
    const screen = await open();
    expect(shows(screen, 'This agent is gone.')).toBe(true);
    expect(await press(screen, 'Start')).toBe(false);
  });

  it('waits for the agent before Start can be pressed', async () => {
    desktop.answers['get-agent-profile'] = () => new Promise(() => {});
    const screen = await open();
    expect(await press(screen, 'Start')).toBe(false);
    expect(shows(screen, 'Runs with')).toBe(false);
  });

  it('offers no other worktree from a worktree', async () => {
    mockParams = { agent: 'a1', worktree: '/demo/shop.worktrees/fix', projectId: 'p' };
    const screen = await open();
    expect(mockForm!.without).toEqual(['worktree', 'worktreeName']);
    await tap(screen, 'Start');
    expect(specs()[0].options).toMatchObject({ worktree: false, agentProfileId: 'a1' });
  });

  it('is not there on an older computer, which gets the name of the agent alone', async () => {
    desktop.methods.delete('create-agent-profile');
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(false);
    expect(shows(screen, 'Model, effort and permissions come from the agent and the folder.')).toBe(true);
    await tap(screen, 'Start');
    expect(specs()[0].options).toEqual({ agentProfileId: 'a1' });
    expect(asked('get-agent-profile')).toEqual([]);
  });
});

describe('the question before the start', () => {
  beforeEach(() => {
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'usage', problems: [{ level: 'warn', code: 'w', text: 'Quota low' }], notes: ['A note'] });
  });

  it('starts only on the yes, and can be asked again', async () => {
    const screen = await open();
    await tap(screen, 'Start');
    expect(said.last()).toMatchObject({ title: 'Before the agent starts', message: 'Quota low\n\nA note' });
    expect(specs()).toEqual([]);
    await said.answer('Cancel');
    expect(specs()).toEqual([]);
    await tap(screen, 'Start');
    await said.answer('Start anyway');
    expect(specs()).toHaveLength(1);
  });

  it('is not asked for a session with no agent', async () => {
    mockParams = {};
    const screen = await open();
    await tap(screen, 'Start');
    expect(said.asked).toEqual([]);
    expect(specs()).toHaveLength(1);
  });
});

describe('the first message', () => {
  it('stays on screen over the keyboard', async () => {
    const screen = await open();
    expect(screen.container.queryAll((node) => node.props.accessibilityLabel === 'keyboard spacer')).toHaveLength(1);
  });

  it('is kept when the start fails, and is sent once for two taps', async () => {
    const wait = later();
    desktop.answers['launch-session'] = () => wait.promise;
    const screen = await open();
    await type(screen, 'What should it work on?', 'Fix the basket');
    await tap(screen, 'Start');
    expect(await press(screen, 'Start')).toBe(false);
    await wait.give({ error: 'The folder is gone' });
    expect(said.last()).toMatchObject({ title: 'Could not start', message: 'The folder is gone' });
    expect(valueOf(screen, 'What should it work on?')).toBe('Fix the basket');
    expect(specs()).toHaveLength(1);
    expect(specs()[0].initialPrompt).toBe('Fix the basket');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("is written by an action of the agent, with the picked folder's branch, and none that needs a selection", async () => {
    desktop.answers['get-agent-actions'] = () => [
      { id: 'x', name: 'Changelog', prompt: 'Write {{project}} on {{branch}}', opens: 'session' },
      { id: 'y', name: 'Explain', prompt: 'Explain {{selection}}', opens: 'session' },
    ];
    const screen = await open();
    expect(textsOf(screen)).not.toContain('Explain');
    await tap(screen, 'Fernwood Shop › Checkout');
    await tap(screen, 'Changelog');
    expect(valueOf(screen, 'What should it work on?')).toBe('Write Fernwood Shop on fix/basket');
    expect(asked('get-agent-actions')[0]).toEqual(['a1']);
  });

  it('names the folder itself where there is no project', async () => {
    desktop.answers['get-agent-actions'] = () => [{ id: 'x', name: 'Look', prompt: 'Look at {{project}}', opens: 'session' }];
    mockParams = { agent: 'a1', folder: '/demo/lantern-infra' };
    const screen = await open();
    await tap(screen, 'Look');
    expect(valueOf(screen, 'What should it work on?')).toMatch(/^Look at .*lantern-infra$/);
  });
});

describe('"Choose a folder…" in New session', () => {
  const walk = ([path]: unknown[]) => ({
    path: path ?? '/demo',
    parent: '/',
    folders: [
      { name: 'new-idea', path: '/demo/new-idea' },
      { name: 'api', path: '/demo/api' },
    ],
  });
  beforeEach(() => {
    mockParams = {};
    desktop.answers['list-folders'] = walk;
    desktop.answers['get-effective-settings'] = () => ({});
  });

  it('starts in a folder never used before, and in no project', async () => {
    const screen = await open();
    await tap(screen, 'Choose a folder…');
    expect(asked('list-folders')).toEqual([['/demo']]);
    await tap(screen, 'new-idea');
    await tap(screen, 'Start here');
    expect(shows(screen, 'Start here')).toBe(false);
    expect(shows(screen, '/demo/new-idea')).toBe(true);
    await tap(screen, 'Start');
    expect(specs()).toEqual([expect.objectContaining({ mode: 'new', projectPath: '/demo/new-idea', projectId: undefined, runtime: 'claude' })]);
  });

  it('takes the project whose folder it is, and can be put away', async () => {
    const screen = await open();
    await tap(screen, 'Choose a folder…');
    await tap(screen, 'Hide the folders');
    expect(shows(screen, 'Start here')).toBe(false);
    await tap(screen, 'Choose a folder…');
    await tap(screen, 'api');
    await tap(screen, 'Start here');
    await tap(screen, 'Start');
    expect(specs()).toEqual([expect.objectContaining({ projectPath: '/demo/api', projectId: 'q' })]);
  });
});

describe('a session that ended before its first message', () => {
  it('starts again under its id, with the options it had and those changed here', async () => {
    desktop.methods.add('get-session-launch');
    desktop.answers['get-session-launch'] = () => ({ runtime: 'claude', projectPath: '/demo/shop', options: { model: 'opus', worktree: false } });
    mockParams = { mode: 'resume', sessionId: 'x1' };
    const screen = await open();
    expect(mockForm).toMatchObject({ runtime: 'claude', resume: false, values: { model: 'opus', worktree: false, dangerouslySkipPermissions: true } });
    await act(async () => mockForm!.onChange({ model: 'sonnet' }));
    await settle();
    await tap(screen, 'Start again');
    expect(specs()).toEqual([{ mode: 'resume', sessionId: 'x1', options: { model: 'sonnet', worktree: false, dangerouslySkipPermissions: true } }]);
  });
});
