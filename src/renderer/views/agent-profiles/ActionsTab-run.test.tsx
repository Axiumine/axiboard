// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running an action: who may run, what goes into its prompt and where the session starts; the palette's rows and the
// shortcuts, which never fire while typing, under a dialog or over a command of the app.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

const place = vi.hoisted((): { now: unknown; project: unknown } => ({ now: null, project: null }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => place.now }));
vi.mock('../../app/shortcuts/new-here', () => ({ projectOf: () => place.project }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));
vi.mock('../../terminal/platform', () => ({ platformIsMac: () => true }));

import { wireAgents } from '../../app/wire/agents';
import { agentRow, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { byName, callsOf, must } from '../../../../testing/must';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { launchNewSession } from '../../app/shell/open-session';
import { app, openSessions } from '../../app/shell/state';
import { closeContextMenu } from '../../ui/context-menu';
import { agentActionCommands } from './ActionsTab-commands';
import { currentSelection, runAgentAction } from './ActionsTab-run';
import { installActionShortcuts } from './ActionsTab-shortcuts';
import { allAgentActions, loadAllActions, syncAgentActions } from './actions-store';
import { agentsData } from './agents-view-state';
import { setAskDialogOpener } from './ask-dialog';
import { partly } from '../../../../testing/stand-in';
import type { OpenSessionEntry } from '../../app/shell/state';

wireAgents();

let page: FakeApi;
let alert: MockInstance;
const asked = vi.fn(() => Promise.resolve());
const fernwood = project('p1', 'Fernwood Shop');
const tidewater = project('p2', 'Tidewater API', { defaultCwd: '/work/p2/app', folders: [{ path: '/work/lantern-infra' }] });

const action = (over: Partial<AgentAction> = {}): AgentAction => ({ id: 'c1', profileId: 'a1', name: 'Review', prompt: 'Review it', opens: 'session', shortcut: '', sortOrder: 0, ...over });

function projects(...list: ReturnType<typeof project>[]): void {
  app.cachedProjectTree = { projects: list };
  app.cachedProjectTreeAll = app.cachedProjectTree;
}

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  agentsData.set({ status: 'ready', rows: [agentRow(), agentRow({ id: 'a2', name: 'Old', status: 'archived' })], error: '' });
  allAgentActions.set([]);
  projects(fernwood);
  place.now = null;
  place.project = null;
  asked.mockClear();
  setAskDialogOpener(asked);
  vi.mocked(launchNewSession).mockClear();
});

afterEach(() => {
  closeContextMenu();
  openSessions.clear();
  app.activeSessionId = null;
  setAskDialogOpener(null);
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const flush = (): Promise<void> => act(async () => {});
const launched = (): [unknown, Record<string, unknown>] => {
  const [target, options] = must(vi.mocked(launchNewSession).mock.calls.at(-1));
  return [target, byName(must(options))];
};
const menuItem = (label: string): HTMLElement => must([...document.querySelectorAll<HTMLElement>('.ctx-item')].find((row) => row.querySelector('.ctx-label')?.textContent === label));

test('the selection is the one of the terminal in front, else the page’s', () => {
  const native = vi.spyOn(window, 'getSelection').mockReturnValue(partly<Selection>({ toString: () => 'from the page' }));
  expect(currentSelection()).toBe('from the page');
  app.activeSessionId = 's1';
  openSessions.set('s1', partly<OpenSessionEntry>({ terminal: partly<OpenSessionEntry['terminal']>({ getSelection: () => 'from the terminal' }) }));
  expect(currentSelection()).toBe('from the terminal');
  native.mockReturnValue(null);
  openSessions.set('s1', partly<OpenSessionEntry>({ terminal: partly<OpenSessionEntry['terminal']>({ getSelection: () => '' }) }));
  expect(currentSelection()).toBe('');
});

test('an action of an agent that is gone does nothing, and one that cannot start says why', () => {
  runAgentAction(action({ profileId: 'nobody' }));
  runAgentAction(action({ profileId: 'a2' }));
  expect(callsOf(alert)).toEqual([['This agent is archived.']]);
  expect(launchNewSession).not.toHaveBeenCalled();
});

test('an Ask action opens the dialog with the session and project the user is in', () => {
  runAgentAction(action({ opens: 'ask' }), { selection: 'x' });
  expect(asked).toHaveBeenLastCalledWith({ profileId: 'a1', actionId: 'c1', selection: 'x' });
  place.now = { kind: 'session', session: { sessionId: 's9' } };
  place.project = fernwood;
  runAgentAction(action({ opens: 'ask' }), { selection: 'y' });
  expect(asked).toHaveBeenLastCalledWith({ profileId: 'a1', actionId: 'c1', selection: 'y', fromSessionId: 's9', projectId: 'p1' });
});

test('a new session that works on a selection is not started without one', async () => {
  runAgentAction(action({ prompt: 'Explain {{selection}}' }), { selection: '   ' });
  await flush();
  expect(alert).toHaveBeenCalledWith('Select some text first: “Review” works on a selection.');
  expect(launchNewSession).not.toHaveBeenCalled();
});

test('with no project it says to add one', () => {
  projects();
  runAgentAction(action(), { selection: '' });
  expect(alert).toHaveBeenCalledWith('Add a project first: a session starts in a project.');
});

test('with one project it starts there, with the prompt filled once', async () => {
  runAgentAction(action({ prompt: '{{project}}: {{selection}}' }), { selection: 'say {{project}}' });
  await flush();
  const [target, options] = launched();
  expect(target).toEqual({ projectPath: '/work/p1', projectId: 'p1' });
  expect(options).toMatchObject({ initialPrompt: 'Fernwood Shop: say {{project}}', agentProfileId: 'a1', runtime: 'claude' });
});

test('{{branch}} is the branch of the first folder that has one, and words when none has', async () => {
  place.project = tidewater;
  projects(fernwood, tidewater);
  must(page.api.getFolderGitStatus).mockImplementation((path) => (path === '/work/p2/app' ? Promise.reject(new Error('not a repository')) : Promise.resolve({ branch: 'fix/login' })));
  runAgentAction(action({ prompt: 'On {{branch}}' }), { selection: '' });
  await flush();
  expect(launched()[1]).toMatchObject({ initialPrompt: 'On fix/login' });
  expect(page.api.getFolderGitStatus).toHaveBeenLastCalledWith('/work/lantern-infra');
  must(page.api.getFolderGitStatus).mockResolvedValue({ branch: '' });
  runAgentAction(action({ prompt: 'Again on {{branch}}' }), { selection: '' });
  await flush();
  expect(launched()[1]).toMatchObject({ initialPrompt: 'Again on the current branch' });
});

test('a project that the window does not list any more has only its own folder asked', async () => {
  place.project = project('p3', 'lantern-infra');
  runAgentAction(action({ prompt: 'On {{branch}}' }), { selection: '' });
  await flush();
  expect(page.api.getFolderGitStatus?.mock.calls).toEqual([['/work/p3']]);
});

test('from elsewhere with several projects one is picked from a menu, and a failed start is told', async () => {
  projects(fernwood, tidewater);
  runAgentAction(action({ prompt: 'On {{branch}}' }), { selection: '' });
  expect(launchNewSession).not.toHaveBeenCalled();
  vi.mocked(launchNewSession).mockImplementationOnce(() => Promise.reject(new Error('The CLI is missing')));
  await act(() => {
    fireEvent.click(menuItem('Tidewater API'));
    return Promise.resolve();
  });
  expect(launched()[0]).toEqual({ projectPath: '/work/p2/app', projectId: 'p2' });
  expect(alert).toHaveBeenCalledWith('The CLI is missing');
  closeContextMenu();
  runAgentAction(action(), { selection: '', anchor: document.body });
  expect(menuItem('Fernwood Shop')).toBeInTheDocument();
});

test('the palette lists the actions of agents that can start, with agent and keys', () => {
  allAgentActions.set([action({ shortcut: 'Cmd+Shift+KeyX' }), action({ id: 'c2', profileId: 'a2' }), action({ id: 'c3', profileId: 'gone' }), action({ id: 'c4', name: 'Plan', opens: 'ask' })]);
  const native = vi.spyOn(window, 'getSelection').mockReturnValue(partly<Selection>({ toString: () => 'picked before' }));
  const commands = agentActionCommands();
  expect(commands.map(({ id, label, group, keys }) => ({ id, label, group, keys }))).toEqual([
    { id: 'agent-action:c1', label: 'Review · Reviewer', group: 'Agents', keys: '⇧⌘X' },
    { id: 'agent-action:c4', label: 'Plan · Reviewer', group: 'Agents', keys: '' },
  ]);
  // The palette's field has the focus by now: the text is the one selected as it opened.
  native.mockReturnValue(null);
  must(commands[1]).run();
  expect(asked).toHaveBeenCalledWith({ profileId: 'a1', actionId: 'c4', selection: 'picked before' });
});

test('a shortcut runs its action, once, and nothing else does', () => {
  installActionShortcuts();
  allAgentActions.set([action({ opens: 'ask', shortcut: 'Cmd+Shift+KeyX' }), action({ id: 'c2', opens: 'ask', shortcut: 'F6' }), action({ id: 'c3', opens: 'ask', shortcut: 'Cmd+Shift+KeyY' })]);
  const press = (key: string, code: string, held: Record<string, boolean> = {}): boolean => fireEvent.keyDown(document.body, { key, code, ...held });
  expect(press('x', 'KeyX', { shiftKey: true })).toBe(true);
  expect(press('u', 'KeyU', { metaKey: true })).toBe(true);
  expect(press('Shift', 'ShiftLeft', { ctrlKey: true })).toBe(true);
  // A command of the app with the same keys wins.
  press('y', 'KeyY', { metaKey: true, shiftKey: true });
  expect(asked).not.toHaveBeenCalled();
  expect(press('x', 'KeyX', { metaKey: true, shiftKey: true })).toBe(false);
  expect(press('x', 'KeyX', { metaKey: true, shiftKey: true, repeat: true })).toBe(false);
  expect(asked).toHaveBeenCalledTimes(1);
  press('F6', 'F6');
  expect(asked).toHaveBeenCalledTimes(2);
  const dialog = document.body.appendChild(document.createElement('div'));
  dialog.className = 'new-session-overlay';
  expect(press('F6', 'F6')).toBe(true);
  expect(asked).toHaveBeenCalledTimes(2);
});

test('an older read of the actions that answers late says nothing; a failed one keeps what there is', async () => {
  let first: (value: unknown) => void = () => {};
  must(page.api.getAgentActions).mockReturnValueOnce(new Promise((resolve) => (first = resolve)));
  const slow = loadAllActions();
  must(page.api.getAgentActions).mockResolvedValue([action({ name: 'newer' })]);
  await loadAllActions();
  first([action({ name: 'older' })]);
  await slow;
  expect(allAgentActions.get().map((one) => one.name)).toEqual(['newer']);
  must(page.api.getAgentActions).mockRejectedValueOnce(new Error('closed'));
  await loadAllActions();
  must(page.api.getAgentActions).mockResolvedValueOnce({ error: 'locked' });
  await loadAllActions();
  expect(allAgentActions.get().map((one) => one.name)).toEqual(['newer']);
});

test('once synced, the actions are read again at every change of the agents', async () => {
  must(page.api.getAgentActions).mockResolvedValue([action()]);
  syncAgentActions();
  await flush();
  must(page.api.getAgentActions).mockResolvedValue([action(), action({ id: 'c2' })]);
  await act(() => {
    page.emit('onAgentProfilesChanged', null);
    return Promise.resolve();
  });
  expect(allAgentActions.get()).toHaveLength(2);
});
