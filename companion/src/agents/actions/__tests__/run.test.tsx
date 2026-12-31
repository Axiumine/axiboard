// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, hook, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, later, press, shows, tap } from '@/agents/testing/knowledge-actions';
import { isRecording, setRecording } from '@/agents/actions/recording';
import { runAgentAction, useActionRun } from '@/agents/actions/run';
import { currentSelection } from '@/agents/actions/selection';
import { useActionCommands } from '@/agents/actions/useActionCommands';
import { clearHandoffs, takeHandoff } from '@/agents/handoff';
import { ActionShortcuts } from '@/components/agents/actions/ActionShortcuts';
import { ActionShortcuts as WebShortcuts } from '@/components/agents/actions/ActionShortcuts.web';
import { RunHost } from '@/components/agents/actions/RunHost';
import { ShortcutField as WebShortcutField, recordsOnMac, shownKeys } from '@/components/agents/actions/ShortcutField.web';
import { usePalette } from '@/palette/store';

// Running an action: what is asked, checked and sent, from its row, the palette and the keys of Axiboard Remote.

const mockPush = jest.fn();
const mockNavigate = jest.fn();
let mockPath = '/agents/a1';
let mockOnComputer = false;
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to), navigate: (to: unknown) => mockNavigate(to) }, usePathname: () => mockPath }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));

const action = (over: object = {}) => ({ id: 'x', profileId: 'a1', name: 'Changelog', prompt: 'Write {{project}} on {{branch}}', opens: 'session' as const, shortcut: '', sortOrder: 0, ...over });
const profile = (over: object = {}) => ({ id: 'a1', name: 'Reviewer', cli: 'claude', status: 'active', approved: true, ...over });
const shop = { id: 'p', name: 'Fernwood Shop', root: '/demo/shop', tracks: [] };
const api = { id: 'q', name: 'Tidewater API', root: '/demo/api', folders: [{ path: '/demo/api/lib' }] };
const spec = () => asked('launch-session').map(([one]) => one);
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  clearHandoffs();
  mockPush.mockClear();
  mockPath = '/agents/a1';
  mockOnComputer = false;
  useActionRun.setState({ place: {}, choosing: null, asking: null, starting: new Set() });
  desktop.methods.add('get-agent-actions').add('get-agent-profiles');
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [profile()],
    'get-project-tree': () => ({ projects: [shop] }),
    'get-effective-settings': () => ({}),
    'get-folder-git-status': () => ({ branch: 'fix/basket' }),
    'launch-session': () => ({ sessionId: 's9' }),
    'get-projects': () => [{ sessions: [{ sessionId: 's1', projectId: 'q' }] }],
  });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const run = async (over: object = {}, selection?: string) => {
  await act(async () => runAgentAction(action(over), selection));
  await settle();
};

describe('an action that opens a session', () => {
  it('is checked in the folder with its account, then names the agent alone and fills the prompt', async () => {
    desktop.answers['get-effective-settings'] = () => ({ claudeConfigDir: '/demo/claude-work' });
    await run();
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: 'claude', claudeConfigDir: '/demo/claude-work' }]]);
    expect(spec()).toEqual([{ mode: 'new', projectPath: '/demo/shop', projectId: 'p', options: { agentProfileId: 'a1' }, initialPrompt: 'Write Fernwood Shop on fix/basket' }]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's9', tab: 'terminal' } });
  });

  it('says the current branch where none is known, from an attached folder when the project has none', async () => {
    desktop.answers['get-project-tree'] = () => ({ projects: [api] });
    desktop.answers['get-folder-git-status'] = (params) => (params[0] === '/demo/api/lib' ? { branch: 'main' } : null);
    await run();
    expect(spec()[0]).toMatchObject({ initialPrompt: 'Write Tidewater API on main' });
    desktop.answers['get-folder-git-status'] = () => {
      throw new Error('no repository');
    };
    await run();
    expect(spec()[1]).toMatchObject({ initialPrompt: 'Write Tidewater API on the current branch' });
  });

  it.each([
    [{ status: 'archived' }, 'This agent is archived.'],
    [{ approved: false }, 'Approve this agent before its first session.'],
  ])('does not start with an agent that cannot (%j)', async (over, reason) => {
    desktop.answers['get-agent-profiles'] = () => [profile(over)];
    await run();
    expect(said.titles()).toEqual([reason]);
    expect(spec()).toEqual([]);
  });

  it('does nothing when its agent is gone, and needs a project', async () => {
    desktop.answers['get-agent-profiles'] = () => [];
    await run();
    expect(said.titles()).toEqual([]);
    desktop.answers['get-agent-profiles'] = () => [profile()];
    desktop.answers['get-project-tree'] = () => ({ projects: [{ ...shop, status: 'done' }] });
    await run();
    expect(said.titles()).toEqual(['Add a project first: a session starts in a project.']);
    expect(spec()).toEqual([]);
  });

  it('does not start when the check says no, and says why when the computer does not start it', async () => {
    desktop.answers['check-agent-start'] = () => ({ error: 'This agent cannot be used.' });
    await run();
    expect(said.last()).toMatchObject({ title: 'Could not start', message: 'This agent cannot be used.' });
    expect(spec()).toEqual([]);
    desktop.answers['check-agent-start'] = () => ({ ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'No login' }], notes: [] });
    await run();
    expect(said.last()).toMatchObject({ title: 'The agent cannot start', message: 'No login' });
    expect(spec()).toEqual([]);
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [], notes: [] });
    desktop.answers['launch-session'] = () => ({ error: 'The folder is gone' });
    await run();
    expect(said.last()).toMatchObject({ title: 'Could not start', message: 'The folder is gone' });
    desktop.answers['launch-session'] = () => ({});
    await run();
    expect(said.last().message).toBe('Could not start the session');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([
    ['cli-off', 'Open CLIs', () => expect(mockNavigate).toHaveBeenLastCalledWith({ pathname: '/settings', params: { tab: 'agents' } })],
    ['cli-missing', 'Open Settings', () => expect(mockNavigate).toHaveBeenLastCalledWith({ pathname: '/settings', params: { tab: 'application' } })],
    ['account-gone', 'Open the agent', () => expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'settings' } })],
  ])('offers the way to where %s is set right', async (code, button, went) => {
    desktop.answers['check-agent-start'] = () => ({ ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code, text: 'Set it right' }], notes: [] });
    await run();
    await said.answer(button);
    went();
    expect(spec()).toEqual([]);
  });

  it('sends one session for a second Run while the first is checked, and can run again after', async () => {
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [{ level: 'warn', code: 'w', text: 'Quota low' }], notes: [] });
    await run();
    await run();
    expect(said.titles()).toEqual(['Before the agent starts']);
    await said.answer('Start anyway');
    expect(spec()).toHaveLength(1);
    await run();
    await said.answer('Cancel');
    expect(spec()).toHaveLength(1);
  });

  it('starts in the project of the session in sight', async () => {
    useActionRun.setState({ place: { sessionId: 's1' } });
    desktop.answers['get-project-tree'] = () => ({ projects: [shop, api] });
    await run();
    expect(spec()[0]).toMatchObject({ projectId: 'q' });
  });

  it('asks which project from elsewhere, and starts once in the one picked', async () => {
    desktop.answers['get-project-tree'] = () => ({ projects: [shop, api] });
    mockPath = '/settings';
    const wait = later();
    desktop.answers['launch-session'] = () => wait.promise;
    const screen = await show(<RunHost />);
    await run();
    expect(shows(screen, 'sheet: Changelog: in')).toBe(true);
    expect(spec()).toEqual([]);
    const pick = useActionRun.getState().choosing!.pick;
    await tap(screen, 'Fernwood Shop');
    await act(async () => pick(shop as never));
    await settle();
    await wait.give({ sessionId: 's9' });
    expect(spec()).toHaveLength(1);
    expect(spec()[0]).toMatchObject({ projectId: 'p' });
  });

  it('lets go of the choice of a project when the sheet is closed', async () => {
    desktop.answers['get-project-tree'] = () => ({ projects: [shop, api] });
    const screen = await show(<RunHost />);
    await run();
    await tap(screen, 'Close sheet');
    expect(useActionRun.getState().choosing).toBeNull();
    expect(spec()).toEqual([]);
  });

  it.each([
    ['/project/p', { projectId: 'p' }],
    ['/session/s1', { sessionId: 's1' }],
    ['/settings', {}],
  ])('knows from %s where the user is', async (path, place) => {
    mockPath = path;
    await show(<RunHost />);
    expect(useActionRun.getState().place).toEqual(place);
  });
});

describe('an action that works on selected text', () => {
  const needs = { prompt: 'Explain {{selection}}' };

  it('asks for the text on a phone, and sends it as written', async () => {
    const screen = await show(<ActionShortcuts />);
    await run(needs);
    expect(shows(screen, 'Text for Changelog')).toBe(true);
    expect(await press(screen, 'Run')).toBe(false);
    const field = screen.container.queryAll((node) => node.type === 'TextInput')[0];
    await act(async () => (field.props.onChangeText as (v: string) => void)('  const a = 1;\n'));
    await tap(screen, 'Run');
    expect(spec()[0]).toMatchObject({ initialPrompt: 'Explain   const a = 1;\n' });
  });

  it('starts nothing when the question is cancelled', async () => {
    const screen = await show(<RunHost />);
    await run(needs);
    await tap(screen, 'Cancel');
    expect(useActionRun.getState().asking).toBeNull();
    expect(spec()).toEqual([]);
  });

  it('asks to select first in Axiboard Remote, and takes what is selected', async () => {
    mockOnComputer = true;
    await run(needs);
    expect(said.titles()).toEqual(['Select some text first: “Changelog” works on a selection.']);
    await run(needs, 'picked');
    expect(spec()[0]).toMatchObject({ initialPrompt: 'Explain picked' });
  });

  it('reads no selection on a phone', () => {
    expect(currentSelection()).toBe('');
  });
});

describe('an action that opens Ask', () => {
  it('goes to Ask with ids in the address, and the selection in memory', async () => {
    useActionRun.setState({ place: { projectId: 'p' } });
    await run({ opens: 'ask' }, 'secret words');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/ask', params: { profileId: 'a1', actionId: 'x', projectId: 'p' } });
    expect(takeHandoff('ask')).toEqual({ selection: 'secret words' });
    await run({ opens: 'ask' });
    expect(takeHandoff('ask')).toBeUndefined();
    expect(spec()).toEqual([]);
  });
});

describe('the actions in the command palette', () => {
  it('lists those of the agents that can start, and runs one', async () => {
    desktop.answers['get-agent-actions'] = () => [action(), action({ id: 'y', profileId: 'a2' }), action({ id: 'z', profileId: 'gone' })];
    desktop.answers['get-agent-profiles'] = () => [profile(), profile({ id: 'a2', approved: false })];
    const commands = await hook(useActionCommands);
    expect(commands.current.map((command) => command.label)).toEqual(['Changelog · Reviewer']);
    await act(async () => usePalette.setState({ open: true }));
    await commands.again();
    await act(async () => commands.current[0].run());
    await settle();
    expect(spec()).toHaveLength(1);
    await act(async () => usePalette.setState({ open: false }));
  });

  it('has none with a computer without them', async () => {
    desktop.methods.clear();
    expect((await hook(useActionCommands)).current).toEqual([]);
    expect(asked('get-agent-actions')).toEqual([]);
  });
});

describe('the keys of Axiboard Remote', () => {
  let listeners: Record<string, ((event: unknown) => void)[]>;
  let dialog: object | null;
  const real = { add: window.addEventListener, remove: window.removeEventListener };

  beforeEach(() => {
    listeners = {};
    dialog = null;
    window.addEventListener = ((name: string, hear: (event: unknown) => void) => void (listeners[name] ??= []).push(hear)) as never;
    window.removeEventListener = ((name: string, hear: (event: unknown) => void) => void (listeners[name] = (listeners[name] ?? []).filter((one) => one !== hear))) as never;
    Object.assign(globalThis, { document: { querySelector: () => dialog } });
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
    desktop.answers['get-agent-actions'] = () => [action({ shortcut: 'Cmd+Shift+KeyX', opens: 'ask' }), action({ id: 'pal', shortcut: 'Cmd+Shift+KeyP', opens: 'ask' })];
  });
  afterEach(async () => {
    await unmountAll();
    window.addEventListener = real.add;
    window.removeEventListener = real.remove;
    delete (globalThis as { document?: unknown }).document;
    setRecording(false);
  });

  const hit = async (name: string, over: object) => {
    const event = { key: 'x', code: 'KeyX', metaKey: true, shiftKey: true, ctrlKey: false, altKey: false, repeat: false, preventDefault: jest.fn(), stopPropagation: jest.fn(), stopImmediatePropagation: jest.fn(), ...over };
    await act(async () => (listeners[name] ?? []).forEach((hear) => hear(event)));
    await settle();
    return event;
  };

  it('runs the action of the keys, once while they are held', async () => {
    await show(<WebShortcuts />);
    const first = await hit('keydown', {});
    expect(first.preventDefault).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledTimes(1);
    await hit('keydown', { repeat: true });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('leaves typing, the palette, dialogs and a recording alone', async () => {
    await show(<WebShortcuts />);
    await hit('keydown', { metaKey: false });
    await hit('keydown', { key: 'p', code: 'KeyP' });
    dialog = {};
    await hit('keydown', {});
    dialog = null;
    setRecording(true);
    await hit('keydown', {});
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('listens for none with a computer without actions', async () => {
    desktop.methods.clear();
    await show(<WebShortcuts />);
    expect(listeners.keydown ?? []).toEqual([]);
  });

  function Field({ keys, onChange }: { keys: string; onChange: (keys: string) => void }) {
    useEffect(() => {}, []);
    return <WebShortcutField keys={keys} onChange={onChange} />;
  }

  it('records the next keys, and holds the actions while it does', async () => {
    const onChange = jest.fn();
    const screen = await show(<Field keys="" onChange={onChange} />);
    await tap(screen, 'Set');
    expect(shows(screen, 'Press the keys…')).toBe(true);
    expect(isRecording()).toBe(true);
    await hit('keydown', { key: 'Meta', code: 'MetaLeft' });
    expect(onChange).not.toHaveBeenCalled();
    await hit('keydown', {});
    expect(onChange).toHaveBeenCalledWith('Cmd+Shift+KeyX');
    expect(isRecording()).toBe(false);
  });

  it('ends a recording on Escape, on leaving the window and on Cancel, keeping the keys', async () => {
    const onChange = jest.fn();
    const screen = await show(<Field keys="Cmd+Shift+KeyX" onChange={onChange} />);
    expect(shows(screen, '⇧⌘X')).toBe(true);
    for (const end of [() => hit('keydown', { key: 'Escape', code: 'Escape' }), () => hit('blur', {}), () => tap(screen, 'Cancel')]) {
      await tap(screen, 'Change');
      await end();
      expect(shows(screen, '⇧⌘X')).toBe(true);
      expect(isRecording()).toBe(false);
    }
    expect(onChange).not.toHaveBeenCalled();
    await tap(screen, 'Remove');
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('judges the keys by the computer it runs on, not by the keys', () => {
    expect([recordsOnMac('Ctrl+KeyH'), shownKeys('Ctrl+KeyH')]).toEqual([true, '⌃H']);
    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
    expect([recordsOnMac('Cmd+KeyH'), shownKeys('Ctrl+KeyH')]).toEqual([false, 'Ctrl+H']);
  });
});
