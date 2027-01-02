// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent: what it shows while there is none, its header and state, what its buttons and menu do, and what
// main refuses, told to the user.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./ExportDialog', () => ({ openExportDialog: vi.fn() }));
vi.mock('./RepositoryShareDialog', () => ({ openRepositoryShare: vi.fn() }));
vi.mock('./ImportDialog', () => ({ openImportDialog: vi.fn() }));
vi.mock('./learn-dialog', () => ({ openLearnDialog: vi.fn() }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));

import { wireAgents } from '../../app/wire/agents';
import { agent, agentRow, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { spiedPage } from '../../../../testing/agent-tab-kit';
import { callsOf, must } from '../../../../testing/must';
import { app, sessionBusyState, sessionMap } from '../../app/shell/state';
import { claudeAccounts } from '../../state/claude-accounts';
import { setSessionAwaiting } from '../../state/session-awaiting';
import { closeContextMenu } from '../../ui/context-menu';
import { launchNewSession } from '../../app/shell/open-session';
import { AgentPage } from './AgentPage';
import { agentActions, registerAgentAction } from './agent-actions';
import { agentTabs, registerAgentTab, type AgentTabProps } from './agent-tabs';
import { createAgent, deleteAgent, showNewAgentMenu } from './agent-changes';
import { openExportDialog } from './ExportDialog';
import { openImportDialog } from './ImportDialog';
import { openLearnDialog } from './learn-dialog';
import { openAgentPage, pickAgent } from './agents-page';
import { agentTabId, agentsData, selectedAgentId } from './agents-view-state';
import { drafts, setDraft } from './instructions-draft';
import { openRepositoryShare } from './RepositoryShareDialog';
import { partly } from '../../../../testing/stand-in';
import type { ClaudeAccount } from '../../state/claude-accounts';

wireAgents();

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;

const View = ({ profile }: Readonly<AgentTabProps>) => <p>view of {profile.name}</p>;

beforeEach(() => {
  ({ page, alert, confirm } = spiedPage());
  agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
  agentTabs.set([]);
  agentActions.set([]);
  agentTabId.set('overview');
  selectedAgentId.set('a1');
  claudeAccounts.set([]);
  drafts.set(new Map());
  localStorage.clear();
});

afterEach(async () => {
  // A menu listens to keys from the turn after it opened: closed before that, it would keep them.
  await new Promise((resolve) => setTimeout(resolve, 0));
  closeContextMenu();
  sessionBusyState.clear();
  sessionMap().clear();
  cleanup();
  document.body.innerHTML = '';
});

async function show(profile: unknown = agent()): Promise<void> {
  must(page.api.getAgentProfile).mockResolvedValue(profile);
  render(<AgentPage />);
  await act(async () => {});
}

const status = (): string => must(document.querySelector('.ws-chip--status')?.textContent);
const item = (label: string): HTMLElement => must([...document.querySelectorAll<HTMLElement>('.ctx-item')].find((row) => row.querySelector('.ctx-label')?.textContent === label));
// With the turn after the click: a menu or a popover listens to keys from then.
const press = async (element: Element): Promise<void> => {
  await act(async () => {
    fireEvent.click(element);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const menu = async (label: string): Promise<void> => {
  await press(screen.getByRole('button', { name: 'More' }));
  await press(item(label));
};

test('with nothing picked it says whether the list is read, could not be, or has agents', async () => {
  selectedAgentId.set(null);
  agentsData.set({ status: 'loading', rows: [], error: '' });
  render(<AgentPage />);
  expect(screen.getByText('Loading agents…')).toBeInTheDocument();
  act(() => agentsData.set({ status: 'error', rows: [], error: 'locked' }));
  expect(screen.getByRole('alert')).toHaveTextContent('The agents could not be read. locked');
  act(() => agentsData.set({ status: 'ready', rows: [agentRow()], error: '' }));
  expect(screen.getByText('Pick an agent from the list.')).toBeInTheDocument();
  act(() => agentsData.set({ status: 'ready', rows: [], error: '' }));
  expect(screen.getByText('Create your first agent')).toBeInTheDocument();
  await press(screen.getByRole('button', { name: 'New agent' }));
  expect(item('Blank agent')).toBeTruthy();
});

test('an agent that cannot be read says why and is read again on Retry', async () => {
  must(page.api.getAgentProfile).mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(agent());
  render(<AgentPage />);
  expect(screen.getByText('Loading…')).toBeInTheDocument();
  await act(async () => {});
  expect(screen.getByRole('alert')).toHaveTextContent('disk full');
  await press(screen.getByText('Retry'));
  expect(screen.getByText('Reviewer')).toBeInTheDocument();
});

test.each([
  ['Archived', { status: 'archived' as const }, {}, false],
  ['Not approved', { approved: false }, {}, false],
  ['Needs you', {}, { attention: 1 }, false],
  ['Ready', {}, {}, false],
  ['Idle', {}, { running: 1 }, false],
  ['Working', {}, { running: 1 }, true],
  ['Awaiting', {}, { running: 1 }, false],
])('the header says %s', async (text, over, figures, isBusy) => {
  agentsData.set({ status: 'ready', rows: [agentRow({ figures })], error: '' });
  if (isBusy) {
    sessionMap().set('s1', { sessionId: 's1', agentId: 'a1' });
    sessionBusyState.set('s1', true);
  }
  if (text === 'Awaiting') {
    sessionMap().set('s1', { sessionId: 's1', agentId: 'a1' });
    setSessionAwaiting('s1', { since: 1, until: 2, for: [] }, null);
  }
  await show(agent(over));
  expect(status()).toBe(text);
  setSessionAwaiting('s1', null, null);
});

test('an agent not yet in the list is Ready and its tabs have no figures', async () => {
  agentsData.set({ status: 'loading', rows: [], error: '' });
  registerAgentTab({ id: 'memory', label: 'Memory', order: 30, figure: (row) => row.figures.memory, View });
  await show();
  expect(status()).toBe('Ready');
  expect(document.querySelector('.ws-tab-meta')).toBeNull();
});

test('the chips say what it runs on and which account, and lead to Settings', async () => {
  claudeAccounts.set([partly<ClaudeAccount>({ id: '/acc/work', label: 'work account' })]);
  await show(agent({ claudeConfigDir: '/acc/work', effort: 'high' }));
  expect(document.querySelector('.ws-chips')).toHaveTextContent('Claude Code · opus · high');
  await press(screen.getByRole('button', { name: 'work account' }));
  expect(pickAgent).toHaveBeenCalledWith('a1', 'settings');
});

test.each([
  [agent(), 'Automatic account', 'Claude Code · opus'],
  [agent({ cli: 'codex', model: '' }), 'Codex login', 'Codex · default model'],
])('an agent with no account of its own says %#', async (profile, account, runs) => {
  await show(profile);
  expect(screen.getByRole('button', { name: account })).toBeInTheDocument();
  expect(document.querySelector('.ws-chips')).toHaveTextContent(runs);
});

test('the tabs are drawn in order with their figures, the picked one shows, an unknown one falls back to the first', async () => {
  agentsData.set({ status: 'ready', rows: [agentRow({ figures: { memory: 4 } })], error: '' });
  registerAgentTab({ id: 'memory', label: 'Memory', order: 30, figure: (row) => row.figures.memory, View });
  const off = registerAgentTab({ id: 'first', label: 'First', order: 10, View: () => <p>the first</p> });
  agentTabId.set('gone');
  await show();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['First', 'Memory4']);
  expect(screen.getByRole('tabpanel')).toHaveTextContent('the first');
  act(() => agentTabId.set('memory'));
  expect(screen.getByRole('tabpanel')).toHaveTextContent('view of Reviewer');
  await press(screen.getByRole('tab', { name: 'First' }));
  expect(pickAgent).toHaveBeenCalledWith('a1', 'first');
  act(() => off());
  expect(screen.getAllByRole('tab')).toHaveLength(1);
});

test('with no tab registered the page is its header alone', async () => {
  await show();
  expect(screen.getByRole('tabpanel')).toBeEmptyDOMElement();
});

test('a registered button runs on the agent, in its order, and is disabled with the reason when it cannot start', async () => {
  const run = vi.fn();
  registerAgentAction({ id: 'b', label: 'Second', icon: '', order: 2, run });
  const off = registerAgentAction({ id: 'a', label: 'First', icon: '', order: 1, run });
  await show();
  const buttons = [...document.querySelectorAll('[data-agent-action]')];
  expect(buttons.map((button) => button.textContent.trim())).toEqual(['First', 'Second']);
  await press(must(buttons[0]));
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), buttons[0]);
  act(() => off());
  expect(document.querySelectorAll('[data-agent-action]')).toHaveLength(1);
});

test('an agent that is not approved offers no session, and says why', async () => {
  registerAgentAction({ id: 'b', label: 'Ask', icon: '', order: 2, run: vi.fn() });
  await show(agent({ approved: false }));
  for (const name of ['New session', 'Ask']) {
    expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('button', { name })).toHaveAttribute('title', 'Approve this agent before its first session.');
  }
});

test('New session with one project starts at once; with several it shows a menu of them', async () => {
  await show();
  await press(screen.getByRole('button', { name: 'New session' }));
  expect(launchNewSession).toHaveBeenCalledWith({ projectPath: '/work/p1', projectId: 'p1' }, { runtime: 'claude', agentProfileId: 'a1' });
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API', { defaultCwd: '/elsewhere' })] };
  await press(screen.getByRole('button', { name: /New session/ }));
  await press(item('Tidewater API'));
  expect(launchNewSession).toHaveBeenLastCalledWith({ projectPath: '/elsewhere', projectId: 'p2' }, { runtime: 'claude', agentProfileId: 'a1' });
});

test('the mark opens the choice of icon and color, which saves, and closes again', async () => {
  must(page.api.updateAgentProfile).mockResolvedValue(agent());
  await show();
  const mark = screen.getByRole('button', { name: 'Icon and color' });
  await press(mark);
  await press(screen.getByRole('button', { name: 'gear' }));
  await press(screen.getByRole('button', { name: 'red' }));
  expect(page.api.updateAgentProfile).toHaveBeenNthCalledWith(1, 'a1', { icon: 'gear' });
  expect(page.api.updateAgentProfile).toHaveBeenNthCalledWith(2, 'a1', { color: 'red' });
  await press(mark);
  expect(mark).toHaveAttribute('aria-expanded', 'false');
  await press(mark);
  // The popover listens from the turn after its effect, which runs as act ends.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
    return Promise.resolve();
  });
  expect(screen.queryByRole('button', { name: 'gear' })).toBeNull();
});

test('the menu duplicates and opens the copy on Settings once the list has it', async () => {
  must(page.api.duplicateAgentProfile).mockResolvedValue(agent({ id: 'a2' }));
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow({ id: 'a2' })]);
  await show();
  await menu('Duplicate');
  expect(openAgentPage).toHaveBeenCalledWith('a2', 'settings');
  expect(agentsData.get().rows.map((row) => row.id)).toEqual(['a2']);
});

test('the menu shares the agent in a repository', async () => {
  await show();
  await menu('Share in a repository…');
  expect(openRepositoryShare).toHaveBeenCalledExactlyOnceWith({ what: 'agent', id: 'a1', name: 'Reviewer' }, { opener: screen.getByRole('button', { name: 'More' }) });
});

test('the menu exports, archives and unarchives', async () => {
  must(page.api.setAgentProfileStatus).mockResolvedValue(agent());
  await show();
  await menu('Export…');
  expect(openExportDialog).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }));
  await menu('Archive');
  expect(page.api.setAgentProfileStatus).toHaveBeenLastCalledWith('a1', 'archived');
});

test('an archived agent is offered Unarchive', async () => {
  must(page.api.setAgentProfileStatus).mockResolvedValue(agent());
  await show(agent({ status: 'archived' }));
  await menu('Unarchive');
  expect(page.api.setAgentProfileStatus).toHaveBeenLastCalledWith('a1', 'active');
});

test.each([
  [1, '1 scheduled task of this agent was paused.'],
  [3, '3 scheduled tasks of this agent were paused.'],
])('deleting asks first, gives up the draft and tells that %i tasks were paused', async (paused, text) => {
  must(page.api.deleteAgentProfile).mockResolvedValue({ pausedSchedules: paused });
  setDraft('a1', 'typed', 'saved');
  await show();
  await menu('Delete…');
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Delete the agent "Reviewer"?'));
  expect(alert).toHaveBeenCalledWith(text);
  expect(drafts.get().size).toBe(0);
  expect(openAgentPage).toHaveBeenCalledWith(null);
});

test('a delete the user gives up, or main refuses, changes nothing', async () => {
  confirm.mockReturnValue(false);
  await deleteAgent({ id: 'a1', name: 'Reviewer' });
  expect(page.api.deleteAgentProfile).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  setDraft('a1', 'typed', 'saved');
  must(page.api.deleteAgentProfile).mockResolvedValue({ error: 'It is running.' });
  await deleteAgent({ id: 'a1', name: 'Reviewer' });
  expect(alert).toHaveBeenCalledWith('It is running.');
  expect(drafts.get().size).toBe(1);
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('a delete with no task paused says nothing', async () => {
  must(page.api.deleteAgentProfile).mockResolvedValue({ pausedSchedules: 0 });
  await deleteAgent({ id: 'a1', name: 'Reviewer' });
  expect(alert).not.toHaveBeenCalled();
});

test('a new agent opens on Settings; a refused or failed one is told and opens nothing', async () => {
  must(page.api.createAgentProfile)
    .mockResolvedValueOnce(agent({ id: 'n1' }))
    .mockResolvedValueOnce({ error: 'Too many agents.' })
    .mockRejectedValueOnce(new Error('gone'));
  await createAgent('t1');
  expect(page.api.createAgentProfile).toHaveBeenCalledWith({ templateId: 't1' });
  expect(openAgentPage).toHaveBeenCalledWith('n1', 'settings');
  vi.mocked(openAgentPage).mockClear();
  await createAgent();
  await createAgent();
  expect(page.api.createAgentProfile).toHaveBeenLastCalledWith({});
  expect(callsOf(alert)).toEqual([['Too many agents.'], ['gone']]);
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('the menu of New agent works without the ready ones, and each row does its thing', async () => {
  must(page.api.getAgentTemplates).mockRejectedValueOnce(new Error('unreadable'));
  must(page.api.createAgentProfile).mockResolvedValue(agent({ id: 'n1' }));
  await showNewAgentMenu(null);
  expect([...document.querySelectorAll('.ctx-label')].map((node) => node.textContent)).toEqual(['Blank agent', 'From the catalog…', 'Describe it, Axiboard writes it…', 'From this project…', 'Import an agent or a subagent…']);
  await press(item('From the catalog…'));
  expect(openAgentPage).toHaveBeenLastCalledWith('catalog:');
  await showNewAgentMenu(null);
  await press(item('Blank agent'));
  await showNewAgentMenu(null);
  await press(item('Describe it, Axiboard writes it…'));
  await showNewAgentMenu(null);
  await press(item('From this project…'));
  await showNewAgentMenu(null);
  await press(item('Import an agent or a subagent…'));
  expect(vi.mocked(openLearnDialog).mock.calls).toEqual([[{ mode: 'describe' }], [{ mode: 'project' }]]);
  expect(openImportDialog).toHaveBeenCalled();
  must(page.api.getAgentTemplates).mockResolvedValue([{ id: 't1', name: 'Code reviewer', text: 'Reads diffs', icon: 'check', color: 'blue' }]);
  await showNewAgentMenu(null);
  await press(item('Code reviewer'));
  expect(page.api.createAgentProfile).toHaveBeenLastCalledWith({ templateId: 't1' });
});

test('templates that are no list are left out', async () => {
  must(page.api.getAgentTemplates).mockResolvedValue({ error: 'no' });
  await showNewAgentMenu(null);
  expect(document.querySelectorAll('.ctx-head')).toHaveLength(0);
});
