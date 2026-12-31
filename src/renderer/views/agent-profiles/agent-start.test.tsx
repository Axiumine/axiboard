// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting a session with an agent: which agents can, what is sent, what stops or warns before, one start for a double
// click, and the menus, the schedule and the choice of a default agent that lead there.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn() }));
vi.mock('../palette/settings-commands', () => ({ openSettingsPage: vi.fn() }));
vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../schedules/ScheduleDialog', () => ({ showScheduleDialog: vi.fn() }));

import { wireAgents } from '../../app/wire/agents';
import { agent, agentRow, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { callsOf, must } from '../../../../testing/must';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { closeContextMenu } from '../../ui/context-menu';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { openSettingsPage } from '../palette/settings-commands';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { ActionChips, actionPrompt, useFormActions } from './ActionChips';
import { actionBranch } from './action-branch';
import { agentActions, isStarting, newSessionWithAgent, startAgentSession, startingSessions, startOrTell, startProjects } from './agent-actions';
import { agentMenuRows, continueItem, defaultMenuAgent, menuAgents, needsDefaults, readDefaults } from './agent-menu';
import { installAgentSchedule } from './agent-schedule';
import { agentFormDefaults, agentStartOptions, defaultAgentOf, defaultFirst, readAgentRows, readDefaultAgent, readStartableAgents, unavailableChoice } from './agent-start';
import { openAgentPage } from './agents-page';
import { agentsData } from './agents-view-state';
import { DefaultAgentSelect, useDefaultAgent } from './DefaultAgentSelect';
import { ProjectRoleSelect } from './ProjectRoleSelect';
import { claudeAccountIn, startWithChecks } from './start-checks';
import { whyNotStartable } from './startable';

wireAgents();

let page: FakeApi;
let alert: MockInstance;

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.mocked(resolveDefaultSessionOptions).mockReset().mockResolvedValue({});
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  agentsData.set({ status: 'ready', rows: [], error: '' });
  agentActions.set([]);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
});

afterEach(async () => {
  // A menu listens to keys from the turn after it opened: closed before that, it would keep them.
  await new Promise((resolve) => setTimeout(resolve, 0));
  closeContextMenu();
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
});

const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (label: string): HTMLButtonElement =>
  must(
    [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === label),
    label,
  );
const item = (label: string): HTMLElement => must([...document.querySelectorAll<HTMLElement>('.ctx-item')].find((row) => row.querySelector('.ctx-label')?.textContent === label));
const request = { profileId: 'a1', projectId: 'p1', projectPath: '/work/p1', cli: 'claude' as const };

test('only active and approved agents can start, and the reason is said for the others', () => {
  expect(whyNotStartable(agentRow({ status: 'archived' }))).toBe('This agent is archived.');
  expect(whyNotStartable(agentRow({ approved: false }))).toBe('Approve this agent before its first session.');
  expect(whyNotStartable(agentRow())).toBe('');
});

test('a saved agent that cannot start any more is shown as such, not as none', () => {
  const rows = [agentRow({ id: 'ok' }), agentRow({ id: 'old', name: 'Old', status: 'archived' })];
  expect(unavailableChoice(rows, 'old')).toEqual({ id: 'old', label: 'Old (cannot start)' });
  expect(unavailableChoice(rows, 'ok')).toBeNull();
  expect(unavailableChoice(rows, '')).toBeNull();
  expect(unavailableChoice(rows, 'deleted')).toBeNull();
});

test('the agents are none when they cannot be read, or the answer is no list', async () => {
  must(page.api.getAgentProfiles).mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce({ error: 'no' });
  expect(await readAgentRows()).toEqual([]);
  expect(await readAgentRows()).toEqual([]);
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow(), agentRow({ id: 'a2', approved: false })]);
  expect((await readStartableAgents()).map((row) => row.id)).toEqual(['a1']);
});

test('the default agent is the track’s, else the project’s, else none', async () => {
  const defaults = { project: 'pa', tracks: { t1: 'ta' } };
  expect(defaultAgentOf(defaults, 't1')).toBe('ta');
  expect(defaultAgentOf(defaults, 't2')).toBe('pa');
  expect(defaultAgentOf(defaults, null)).toBe('pa');
  expect(defaultAgentOf(null, 't1')).toBeNull();
  must(page.api.getAgentDefaults).mockResolvedValueOnce(defaults).mockRejectedValueOnce(new Error('no'));
  expect(await readDefaultAgent('p1', 't1')).toBe('ta');
  expect(await readDefaultAgent('p1', 't1')).toBeNull();
  expect(await readDefaultAgent(null, 't1')).toBeNull();
  expect(defaultFirst([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 'b').map((one) => one.id)).toEqual(['b', 'a', 'c']);
  expect(defaultFirst([{ id: 'a' }], null)).toEqual([{ id: 'a' }]);
});

test('the form of an agent shows its settings over the folder’s, and the account of the project before its own', () => {
  const source = { agent: agentRow({ cli: 'claude', model: 'opus', claudeConfigDir: '/acc/agent' }), folder: { model: 'haiku', worktree: true } };
  expect(agentFormDefaults({ ...source, cli: 'claude' })).toMatchObject({ model: 'opus', worktree: true, claudeConfigDir: '/acc/agent' });
  expect(agentFormDefaults({ ...source, cli: 'claude', projectAccount: '/acc/project' })).toMatchObject({ claudeConfigDir: '/acc/project' });
  expect(agentFormDefaults({ ...source, cli: 'codex' })).not.toHaveProperty('claudeConfigDir');
});

test('a start sends the folder’s settings of that CLI, what the user changed, and the changes apart', () => {
  const folder = { model: 'haiku', codexModel: 'x', somethingElse: 1 };
  expect(agentStartOptions('a1', 'claude', folder, {})).toEqual({ model: 'haiku', runtime: 'claude', agentProfileId: 'a1' });
  expect(agentStartOptions('a1', 'claude', folder, { model: 'fable' })).toEqual({ model: 'fable', runtime: 'claude', agentProfileId: 'a1', agentOverrides: { model: 'fable' } });
});

test('the Claude account of the options is sent with the check only when there is one', () => {
  expect(claudeAccountIn({ claudeConfigDir: '/acc' })).toEqual({ claudeConfigDir: '/acc' });
  expect(claudeAccountIn({ claudeConfigDir: '' })).toEqual({});
  expect(claudeAccountIn({ claudeConfigDir: 3 })).toEqual({});
});

test('a start that the check refuses with an error is told and does not start', async () => {
  must(page.api.checkAgentStart).mockResolvedValue({ error: 'No such agent' });
  const start = vi.fn();
  expect(await startWithChecks(request, start)).toBe(false);
  expect(alert).toHaveBeenCalledWith('No such agent');
  expect(start).not.toHaveBeenCalled();
});

test.each([
  ['cli-off', 'Open CLIs & sessions', () => expect(openSettingsPage).toHaveBeenCalledWith('agents')],
  ['cli-missing', 'Open Settings', () => expect(openSettingsPage).toHaveBeenCalledWith('application')],
  ['agent-archived', 'Open the agent', () => expect(openAgentPage).toHaveBeenCalledWith('a1', 'overview')],
  ['agent-not-approved', 'Open the agent', () => expect(openAgentPage).toHaveBeenCalledWith('a1', 'overview')],
  ['account-gone', 'Open the agent', () => expect(openAgentPage).toHaveBeenCalledWith('a1', 'settings')],
  ['effort-invalid', 'Open the agent', () => expect(openAgentPage).toHaveBeenCalledWith('a1', 'settings')],
])('a %s stops the start and leads to where it is set right', async (code, label, led) => {
  must(page.api.checkAgentStart).mockResolvedValue({ ok: false, problems: [{ code, text: `<b>${code}</b>` }], notes: [] });
  const start = vi.fn();
  const started = startWithChecks(request, start);
  await act(async () => {});
  expect(document.querySelector('.add-project-hint')?.textContent).toBe(`<b>${code}</b>`);
  await press(button(label));
  expect(await started).toBe(false);
  led();
  expect(start).not.toHaveBeenCalled();
  expect(document.querySelector('.gg-dialog')).toBeNull();
});

test.each([
  ['a problem with no place to set it', 'quota-full', () => {}],
  ['a project window', 'cli-off', () => setProjectWindowInfo({})],
  ['a session window', 'cli-off', () => setSessionWindowInfo({ sessionId: 's' })],
])('%s only says why, with one button', async (_, code, arrange) => {
  arrange();
  must(page.api.checkAgentStart).mockResolvedValue({ ok: false, problems: [{ code, text: 'No.' }], notes: [] });
  const started = startWithChecks(request, vi.fn());
  await act(async () => {});
  expect(document.querySelector('.gg-dialog-cancel')).toBeNull();
  await press(must(document.querySelector('.gg-dialog-primary')));
  await started;
  expect(openSettingsPage).not.toHaveBeenCalled();
});

test('closing the dialog that stops a start does not start it', async () => {
  must(page.api.checkAgentStart).mockResolvedValue({ ok: false, problems: [{ code: 'cli-off', text: 'Off.' }], notes: [] });
  const start = vi.fn();
  const started = startWithChecks(request, start);
  await act(async () => {});
  await press(button('Close'));
  expect(await started).toBe(false);
  expect(openSettingsPage).not.toHaveBeenCalled();
});

test('a warning is shown with the notes, and only a yes starts', async () => {
  must(page.api.checkAgentStart).mockResolvedValue({ ok: true, problems: [{ code: 'w', text: 'Paid per use.' }], notes: ['A note.'] });
  const start = vi.fn();
  const refused = startWithChecks(request, start);
  await act(async () => {});
  expect([...document.querySelectorAll('.add-project-hint')].map((node) => node.textContent)).toEqual(['Paid per use.', 'A note.']);
  await press(button('Cancel'));
  expect(await refused).toBe(false);
  expect(start).not.toHaveBeenCalled();
  const accepted = startWithChecks(request, start);
  await act(async () => {});
  await press(button('Start anyway'));
  expect(await accepted).toBe(true);
  expect(start).toHaveBeenCalledTimes(1);
});

test('the same start under way is not made twice; another prompt is another start', async () => {
  let release: () => void = () => {};
  const waiting = new Promise<void>((resolve) => (release = resolve));
  vi.mocked(resolveDefaultSessionOptions).mockImplementation(async () => {
    await waiting;
    return { model: 'haiku' };
  });
  const target = { projectPath: '/work/p1', projectId: 'p1' };
  const one = startAgentSession({ id: 'a1', cli: 'claude' }, target);
  const two = startAgentSession({ id: 'a1', cli: 'claude' }, target);
  const other = startAgentSession({ id: 'a1', cli: 'claude' }, target, { initialPrompt: 'x' });
  expect(isStarting(startingSessions.get(), 'a1')).toBe(true);
  expect(isStarting(startingSessions.get(), 'a')).toBe(false);
  release();
  await Promise.all([one, two, other]);
  expect(launchNewSession).toHaveBeenCalledTimes(2);
  expect(launchNewSession).toHaveBeenNthCalledWith(1, target, { model: 'haiku', runtime: 'claude', agentProfileId: 'a1' });
  expect(launchNewSession).toHaveBeenNthCalledWith(2, target, { model: 'haiku', initialPrompt: 'x', runtime: 'claude', agentProfileId: 'a1' });
  expect(startingSessions.get().size).toBe(0);
  await startAgentSession({ id: 'a1', cli: 'claude' }, { projectPath: '/nowhere' });
  expect(launchNewSession).toHaveBeenCalledTimes(3);
});

test.each([
  [new Error('spawn failed'), 'spawn failed'],
  ['no shell', 'no shell'],
])('a start that fails says why and can be tried again', async (error, text) => {
  vi.mocked(resolveDefaultSessionOptions).mockRejectedValueOnce(error);
  startOrTell({ id: 'a1', cli: 'claude' }, { projectPath: '/work/p1' });
  await act(async () => {});
  expect(alert).toHaveBeenCalledWith(text);
  expect(startingSessions.get().size).toBe(0);
});

test('the projects a session can start in are those not done or archived, by name', () => {
  app.cachedProjectTree = { projects: [project('z', 'Zeta'), project('a', 'Alpha'), project('d', 'Done', { status: 'done' }), project('r', 'Gone', { status: 'archived' })] };
  expect(startProjects().map((one) => one.name)).toEqual(['Alpha', 'Zeta']);
});

test('New session says why it cannot, or that there is no project', () => {
  newSessionWithAgent(agentRow({ approved: false }), document.body);
  app.cachedProjectTree = { projects: [] };
  newSessionWithAgent(agentRow(), document.body);
  expect(callsOf(alert)).toEqual([['Approve this agent before its first session.'], ['Add a project first: a session starts in a project.']]);
});

test('the menus list the startable agents with the project’s default first, read once until the agents change', async () => {
  agentsData.set({ status: 'ready', rows: [agentRow({ id: 'x', name: 'Xi' }), agentRow({ id: 'y', name: 'Upsilon' }), agentRow({ id: 'z', approved: false })], error: '' });
  expect(needsDefaults('p1')).toBe(true);
  expect(menuAgents('p1').map((one) => one.id)).toEqual(['x', 'y']);
  must(page.api.getAgentDefaults).mockResolvedValue({ project: 'y', tracks: { t1: 'x' } });
  await readDefaults('p1');
  expect(needsDefaults('p1')).toBe(false);
  expect(menuAgents('p1').map((one) => one.id)).toEqual(['y', 'x']);
  expect(menuAgents('p1', 't1').map((one) => one.id)).toEqual(['x', 'y']);
  expect(menuAgents().map((one) => one.id)).toEqual(['x', 'y']);
  expect(defaultMenuAgent('p1')?.id).toBe('y');
  expect(defaultMenuAgent('p9')).toBeUndefined();
  agentsData.set({ status: 'ready', rows: [...agentsData.get().rows], error: '' });
  expect(needsDefaults('p1')).toBe(true);
});

test('defaults that cannot be read leave the order of the user, and no agents need none', async () => {
  expect(needsDefaults('p2')).toBe(false);
  agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
  must(page.api.getAgentDefaults).mockRejectedValue(new Error('no'));
  await readDefaults('p2');
  expect(needsDefaults('p2')).toBe(false);
  expect(defaultMenuAgent('p2')).toBeUndefined();
});

test('Continue is a plain row without agents, else a menu of another session or one with an agent', () => {
  const open = vi.fn();
  const plain = continueItem({ label: 'Continue in…' }, open);
  expect(plain).not.toHaveProperty('submenu');
  must('onClick' in plain ? plain.onClick : undefined)();
  agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
  const withAgents = continueItem({ label: 'Continue in…' }, open);
  const rows = must('submenu' in withAgents ? withAgents.submenu : undefined);
  for (const row of rows) if ('onClick' in row) row.onClick();
  expect(callsOf(open)).toEqual([[], [], ['a1']]);
  const picked = vi.fn();
  agentMenuRows(agentsData.get().rows, picked)[0]?.onClick();
  expect(picked).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }));
});

function runSchedule(row: Parameters<typeof agent>[0] = {}): void {
  installAgentSchedule();
  must(agentActions.get().find((one) => one.id === 'schedule')).run(agent(row), document.body);
}

test('Schedule opens the dialog with the agent, at once with one project and from a menu with more', async () => {
  runSchedule();
  expect(showScheduleDialog).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', draft: { name: 'Reviewer', prompt: '', every: 'day', agentProfileId: 'a1' } }));
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API')] };
  runSchedule();
  await press(item('Tidewater API'));
  expect(showScheduleDialog).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p2' }));
});

test('Schedule says why it cannot: the agent, or no project', () => {
  runSchedule({ status: 'archived' });
  app.cachedProjectTree = { projects: [] };
  runSchedule();
  expect(callsOf(alert)).toEqual([['This agent is archived.'], ['Add a project first: a task runs in a project.']]);
  expect(showScheduleDialog).not.toHaveBeenCalled();
});

function Default({ scope = 'project', scopeId = 'p1' }: Readonly<{ scope?: 'project' | 'track'; scopeId?: string }>) {
  const value = useDefaultAgent({ scope, projectId: 'p1', scopeId });
  return <DefaultAgentSelect value={value} className="pick" none="No default" />;
}
const select = (): HTMLSelectElement => must(document.querySelector('select'));

test('the default agent shows what is saved, saves a pick, and shows the saved one again when main refuses', async () => {
  let saved = 'a1';
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow(), agentRow({ id: 'a2', name: 'Writer' })]);
  must(page.api.getAgentDefaults).mockImplementation(() => Promise.resolve({ project: saved, tracks: {} }));
  must(page.api.setAgentDefault).mockImplementation((_scope, _id, agentId) => {
    saved = typeof agentId === 'string' ? agentId : '';
    return {};
    return Promise.resolve();
  });
  render(<Default />);
  await act(async () => {});
  expect(select().value).toBe('a1');
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: 'a2' } })));
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: '' } })));
  expect(vi.mocked(must(page.api.setAgentDefault)).mock.calls).toEqual([
    ['project', 'p1', 'a2'],
    ['project', 'p1', null],
  ]);
  must(page.api.setAgentDefault).mockResolvedValueOnce({ error: 'Not allowed.' });
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: 'a2' } })));
  expect(alert).toHaveBeenCalledWith('Not allowed.');
  expect(select().value).toBe('');
});

test('a track’s default is read from its tracks, and an agent that cannot start is still listed as the saved one', async () => {
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow({ status: 'archived', name: 'Old' })]);
  must(page.api.getAgentDefaults).mockResolvedValue({ project: null, tracks: { t1: 'a1' } });
  render(<Default scope="track" scopeId="t1" />);
  await act(async () => {});
  expect(screen.getByRole('option', { name: 'Old (cannot start)' })).toBeInTheDocument();
  expect(select().value).toBe('a1');
});

test('the field is absent with no agent or when nothing can be read, and follows changes of the agents', async () => {
  must(page.api.getAgentDefaults).mockRejectedValueOnce(new Error('no'));
  const view = render(<Default scope="track" scopeId="t9" />);
  await act(async () => {});
  expect(view.container).toBeEmptyDOMElement();
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow()]);
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  expect(select().value).toBe('');
});

test('an answer that comes after the field is gone is dropped', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.getAgentDefaults).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  render(<Default />).unmount();
  render(<ProjectRoleSelect projectId="p1" role="fixer" label="Fixer" none="None" />).unmount();
  await act(() => {
    answer({ project: 'a1', tracks: {} });
    return Promise.resolve();
  });
  expect(document.querySelector('select')).toBeNull();
});

test('a role of a project shows who has it, saves a pick and goes back when refused', async () => {
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow(), agentRow({ id: 'a2', name: 'Writer' })]);
  must(page.api.getAgentLandingSettings).mockResolvedValue({ roles: { fixer: 'a1' } });
  must(page.api.setAgentProjectRole).mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValue({ error: 'No.' });
  render(<ProjectRoleSelect projectId="p1" role="fixer" label="Fixer" none="None" />);
  await act(async () => {});
  expect(select().value).toBe('a1');
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: 'a2' } })));
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: '' } })));
  expect(page.api.setAgentProjectRole).toHaveBeenLastCalledWith('p1', 'fixer', null);
  await act(() => Promise.resolve(fireEvent.change(select(), { target: { value: 'a1' } })));
  expect(alert).toHaveBeenCalledWith('No.');
  expect(select().value).toBe('');
});

test('a role with nobody in it shows none, and with no agent able to start there is no field', async () => {
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow()]);
  const view = render(<ProjectRoleSelect projectId="p1" role="reviewer" label="Reviewer" none="None" />);
  await act(async () => {});
  expect(select().value).toBe('');
  view.unmount();
  must(page.api.getAgentProfiles).mockResolvedValue([]);
  must(page.api.getAgentLandingSettings).mockRejectedValueOnce(new Error('no'));
  render(<ProjectRoleSelect projectId="p1" role="reviewer" label="Reviewer" none="None" />);
  await act(async () => {});
  expect(document.querySelector('select')).toBeNull();
});

function Chips({ id, onPick }: Readonly<{ id: string; onPick: (prompt: string) => void }>) {
  return <ActionChips actions={useFormActions(id)} onPick={(action) => onPick(actionPrompt(action, { project: 'Fernwood Shop' }))} />;
}
const action = (name: string, prompt: string) => ({ id: name, profileId: 'a1', name, prompt, opens: 'session' });

test('a form offers the actions of its agent but those on a selection, and picking one writes its prompt', async () => {
  must(page.api.getAgentActions).mockResolvedValue([action('Review', 'Review {{project}} on {{branch}}'), action('Explain', 'Explain {{selection}}')]);
  const pick = vi.fn();
  render(<Chips id="a1" onPick={pick} />);
  await act(async () => {});
  expect(screen.getAllByRole('button').map((one) => one.textContent)).toEqual(['Review']);
  await press(button('Review'));
  expect(pick).toHaveBeenCalledWith('Review Fernwood Shop on the current branch');
});

test('a form has no actions with no agent, an error answer, a failure or an answer too late', async () => {
  must(page.api.getAgentActions).mockResolvedValueOnce({ error: 'no' }).mockRejectedValueOnce(new Error('no'));
  const view = render(<Chips id="" onPick={vi.fn()} />);
  await act(async () => {});
  expect(page.api.getAgentActions).not.toHaveBeenCalled();
  for (const id of ['a1', 'a2']) {
    view.rerender(<Chips id={id} onPick={vi.fn()} />);
    await act(async () => {});
    expect(view.container).toBeEmptyDOMElement();
  }
  let answer: (value: unknown) => void = () => {};
  must(page.api.getAgentActions).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  view.rerender(<Chips id="a3" onPick={vi.fn()} />);
  view.unmount();
  await act(() => {
    answer([action('Late', 'x')]);
    return Promise.resolve();
  });
  expect(view.container).toBeEmptyDOMElement();
});

test('the branch is the folder’s, else that of the first attached folder on one, else none', async () => {
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop', { folders: [{ path: '/repo/a' }, { path: '/repo/b' }] })] };
  must(page.api.getFolderGitStatus).mockImplementation((path) => {
    if (path === '/work/p1') throw new Error('not a repository');
    return path === '/repo/b' ? { branch: 'feature' } : null;
    return Promise.resolve();
  });
  expect(await actionBranch('/work/p1', 'p1')).toBe('feature');
  expect(await actionBranch('/work/p1', 'gone')).toBe('');
});
