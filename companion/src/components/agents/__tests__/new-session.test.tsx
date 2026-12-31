// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import NewSessionScreen from '@/app/new';
import { useSharedContent } from '@/share/content';

// New session as a whole, with an agent, with what another app shared, and without either.

let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();
const mockReturn = jest.fn(() => false);
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('expo-router', () => ({ router: { replace: (to: unknown) => mockReplace(to) }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams, useNavigation: () => ({}) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/open-session', () => ({ returnToProject: (...args: unknown[]) => (mockReturn as (...a: unknown[]) => boolean)(...args) }));
let mockOptions: { values: object; onChange: (next: object) => void } | null = null;
jest.mock('@/components/OptionsForm', () => ({
  OptionsForm: (props: typeof mockOptions) => {
    mockOptions = props;
    return null;
  },
}));
const mockUpload = jest.fn(async (..._args: unknown[]) => '/computer/shared/photo.jpg');
jest.mock('@/sessions/attachments', () => ({ prepareSharedImage: async (image: object) => image, uploadAttachment: (...args: unknown[]) => mockUpload(...args) }));

const tree = {
  projects: [
    { id: 'p', name: 'Fernwood Shop', root: '/demo/shop', tracks: [{ id: 't1', name: 'Checkout', cwd: '/demo/shop/checkout' }] },
    { id: 'q', name: 'Tidewater API', root: '/demo/api' },
    { id: 'd', name: 'Gone', root: '/demo/gone', status: 'done' },
  ],
};
const folders = Array.from({ length: 6 }, (_, i) => ({ folder: `f${i}`, projectPath: `/demo/folder${i}`, sessions: [{ sessionId: `old${i}`, projectPath: `/demo/folder${i}`, runtime: 'codex', name: 'Old talk', projectId: 'p' }] }));

beforeEach(() => {
  newDesktop();
  mockParams = {};
  mockOptions = null;
  Object.assign(desktop.answers, {
    'get-projects': () => folders,
    'get-project-tree': () => tree,
    'get-harnesses': () => [
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
    ],
    'get-effective-settings': () => ({ worktree: true, permissionMode: 'plan' }),
    'launch-session': () => ({ sessionId: 's9' }),
  });
  useSharedContent.getState().put(null);
  [mockReplace, mockReturn, mockUpload].forEach((mock) => mock.mockClear());
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<NewSessionScreen />);
type Screen = Awaited<ReturnType<typeof open>>;
const press = async (screen: Screen, label: string) => {
  expect(await pressText(screen, label)).toBe(true);
  await settle();
};
const spec = () => asked('launch-session')[0][0] as Record<string, any>;
const type = async (screen: Screen, text: string) => {
  const field = screen.container.queryAll((node) => node.type === 'TextInput')[0];
  await act(async () => (field.props.onChangeText as (value: string) => void)(text));
};

describe('New session with an agent', () => {
  it("sends the agent's options and no CLI, and hides the options the agent brings", async () => {
    mockParams = { agent: 'a2' };
    const screen = await open();
    expect(textsOf(screen)).not.toContain('Options');
    await press(screen, 'Start');
    expect(spec()).toEqual({ mode: 'new', projectPath: '/demo/shop', projectId: 'p', options: { agentProfileId: 'a2' } });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's9', tab: 'terminal' } });
  });

  it('lets go of the CLI picked before when an agent is chosen, and sends one picked after', async () => {
    const screen = await open();
    await press(screen, 'Codex');
    await press(screen, 'Reviewer');
    expect(asked('check-agent-start').at(-1)).toEqual([expect.objectContaining({ profileId: 'a1', cli: null })]);
    await press(screen, 'Codex');
    await press(screen, 'Start');
    expect(spec()).toMatchObject({ runtime: 'codex', options: { agentProfileId: 'a1' } });
  });

  it('keeps the CLI picked before when None is chosen', async () => {
    const screen = await open();
    await press(screen, 'Codex');
    await press(screen, 'None');
    await press(screen, 'Start');
    expect(spec()).toMatchObject({ runtime: 'codex' });
    expect(spec().options).not.toHaveProperty('agentProfileId');
  });

  it('asks for no worktree from a worktree, also with an agent', async () => {
    mockParams = { worktree: '/demo/shop.worktrees/fix', projectId: 'p', agent: 'a1' };
    const screen = await open();
    await press(screen, 'Start');
    expect(spec()).toMatchObject({ projectPath: '/demo/shop.worktrees/fix', options: { agentProfileId: 'a1', worktree: false } });
  });

  it('lists a worktree once, as the worktree, though a session ran there before', async () => {
    mockParams = { worktree: '/demo/folder0', projectId: 'p' };
    const screen = await open();
    expect(textsOf(screen).filter((text) => text === '/demo/folder0')).toHaveLength(0);
    expect(textsOf(screen)).toContain('worktree');
  });

  it('cannot start while the asked agent is gone', async () => {
    mockParams = { agent: 'removed' };
    const screen = await open();
    expect(await pressText(screen, 'Start')).toBe(false);
  });

  it('offers no agent to a sign-in on an account', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    mockParams = { account: '/demo/claude-work' };
    const screen = await open();
    await press(screen, 'Start');
    expect(spec().options).toMatchObject({ claudeConfigDir: '/demo/claude-work' });
    expect(spec().options).not.toHaveProperty('agentProfileId');
  });
});

describe('New session with what another app shared', () => {
  const share = (content: object) => {
    useSharedContent.getState().put({ id: 'sh', ...content } as never);
    mockParams = { shared: 'sh' };
  };

  it('has the text in the first message, to change, and no plain terminal', async () => {
    share({ kind: 'text', text: 'https://example.com/a' });
    const screen = await open();
    expect(textsOf(screen)).not.toContain('Terminal');
    expect(asked('launch-session')).toEqual([]);
    await type(screen, 'Read this https://example.com/a');
    await press(screen, 'Start');
    expect(spec().initialPrompt).toBe('Read this https://example.com/a');
    expect(useSharedContent.getState().content).toBeNull();
  });

  const picture = { kind: 'image', uri: 'file:///cache/shared/x', mimeType: 'image/png', width: 1, height: 1, size: 1 };

  it('uploads the image only at Start and names it after the message', async () => {
    share({ ...picture, text: 'What is this?' });
    const screen = await open();
    expect(mockUpload).not.toHaveBeenCalled();
    await press(screen, 'Start');
    expect(spec().initialPrompt).toBe('What is this?\n\n/computer/shared/photo.jpg');
  });

  it('sends nothing of a removed image', async () => {
    share(picture);
    const screen = await open();
    await pressLabel(screen, 'Remove the shared image');
    await press(screen, 'Start');
    expect(mockUpload).not.toHaveBeenCalled();
    expect(spec()).not.toHaveProperty('initialPrompt');
  });

  it('starts nothing when the image cannot be sent, and keeps the share', async () => {
    share(picture);
    mockUpload.mockRejectedValueOnce(new Error('Too large'));
    const screen = await open();
    await press(screen, 'Start');
    expect(Alert.alert).toHaveBeenCalledWith('Could not start', 'Too large');
    expect(asked('launch-session')).toEqual([]);
    expect(useSharedContent.getState().content).not.toBeNull();
  });
});

describe('New session as before', () => {
  it('offers a folder once, not one a project already is, and no more than forty places', async () => {
    desktop.answers['get-project-tree'] = () => ({
      projects: [
        {
          id: 'p',
          name: 'Fernwood Shop',
          root: '/old',
          defaultCwd: '/demo/shop',
          tracks: [
            { id: 't', name: 'Checkout' },
            { id: 'u', name: 'Done one', status: 'done' },
          ],
        },
      ],
    });
    const many = Array.from({ length: 50 }, (_, i) => ({ folder: `m${i}`, projectPath: `/demo/many${i}`, sessions: [] }));
    desktop.answers['get-projects'] = () => [{ folder: 's', projectPath: '/demo/shop', sessions: [] }, ...many, many[0]];
    desktop.answers['get-harnesses'] = () => [{ id: 'claude', label: 'Claude Code', enabled: false }];
    const screen = await open();
    expect(textsOf(screen)).not.toContain('Claude Code');
    await press(screen, 'Show all 41');
    await press(screen, 'Fernwood Shop › Checkout');
    await press(screen, 'Start');
    expect(spec()).toMatchObject({ projectPath: '/demo/shop', trackId: 't', runtime: 'terminal' });
  });

  it('starts with Claude, and nowhere, while the computer lists nothing', async () => {
    desktop.answers['get-project-tree'] = () => ({ projects: [] });
    desktop.answers['get-projects'] = () => [];
    desktop.answers['get-harnesses'] = () => [];
    desktop.answers['get-effective-settings'] = () => null;
    const screen = await open();
    expect(await pressText(screen, 'Start')).toBe(false);
  });

  it('waits for the lists, and does not offer to resume what it has not read', async () => {
    desktop.answers['get-projects'] = () => new Promise(() => {});
    mockParams = { mode: 'resume', sessionId: 'old1' };
    const screen = await open();
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).not.toHaveLength(0);
    expect(await pressText(screen, 'Resume')).toBe(false);
  });

  it('resumes on Claude a conversation that names no CLI', async () => {
    desktop.answers['get-projects'] = () => [{ folder: 'x', projectPath: '/demo/shop', sessions: [{ sessionId: 'bare', projectPath: '/demo/shop', name: 'Bare' }] }];
    mockParams = { mode: 'resume', sessionId: 'bare' };
    const screen = await open();
    await press(screen, 'Resume');
    expect(spec()).toMatchObject({ mode: 'resume', options: { permissionMode: 'plan' } });
  });

  it('shows the first places, the rest on request, and starts in the one chosen with the options set', async () => {
    const screen = await open();
    expect(textsOf(screen)).not.toContain('Gone');
    await press(screen, `Show all ${3 + folders.length}`);
    await press(screen, 'Fernwood Shop › Checkout');
    await act(async () => mockOptions!.onChange({ permissionMode: 'acceptEdits' }));
    await type(screen, '  Go  ');
    await press(screen, 'Start');
    expect(spec()).toEqual({ mode: 'new', projectPath: '/demo/shop/checkout', projectId: 'p', trackId: 't1', runtime: 'claude', options: { worktree: true, permissionMode: 'acceptEdits' }, initialPrompt: '  Go  '.trim() });
  });

  it('starts a plain terminal with no options and no message', async () => {
    const screen = await open();
    await press(screen, 'Terminal');
    expect(textsOf(screen)).not.toContain('First message (optional)');
    await press(screen, 'Start');
    expect(spec()).toEqual({ mode: 'new', projectPath: '/demo/shop', projectId: 'p', runtime: 'terminal' });
  });

  it('starts from a folder of the Sessions list, and goes back to a project page that opened it', async () => {
    mockParams = { folder: '/demo/folder1' };
    mockReturn.mockReturnValueOnce(true);
    const screen = await open();
    await press(screen, 'Start');
    expect(spec()).toMatchObject({ projectPath: '/demo/folder1' });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('resumes a conversation with its options and no agent', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    mockParams = { mode: 'resume', sessionId: 'old1', agent: 'a1' };
    const screen = await open();
    expect(textsOf(screen)).toContain('Old talk');
    expect(textsOf(screen)).not.toContain('Agent');
    await press(screen, 'Resume');
    expect(spec()).toEqual({ mode: 'resume', sessionId: 'old1', options: expect.not.objectContaining({ agentProfileId: 'a1' }) });
  });

  it('names a conversation it cannot find by its id, and cannot resume it', async () => {
    mockParams = { mode: 'resume', sessionId: 'nowhere' };
    const screen = await open();
    expect(textsOf(screen)).toContain('nowhere');
    expect(await pressText(screen, 'Resume')).toBe(false);
  });

  it.each([
    [{ error: 'The folder is gone' }, 'The folder is gone'],
    [{}, 'Could not start the session'],
  ])('stays and says why the computer did not start it: %j', async (answer, message) => {
    desktop.answers['launch-session'] = () => answer;
    const screen = await open();
    await press(screen, 'Start');
    expect(Alert.alert).toHaveBeenCalledWith('Could not start', message);
    expect(textsOf(screen)).toContain('Start');
  });
});
