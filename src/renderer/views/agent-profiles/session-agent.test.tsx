// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of a session's agent on rows and headers: the agent as it is now, the name kept of a deleted one, and a click
// that opens its page without opening the session under it. And what the Agents section installs in each kind of window.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./ask-install', () => ({ installAsk: vi.fn() }));
vi.mock('./learn-open', () => ({ installLearn: vi.fn() }));
vi.mock('../checks/install', () => ({ installBranchCheck: vi.fn() }));
vi.mock('./agent-schedule', () => ({ installAgentSchedule: vi.fn() }));
vi.mock('../unattended/install', () => ({ installUnattended: vi.fn(), openedSummary: vi.fn((target: string) => target === 'summary') }));
vi.mock('./actions-store', () => ({ syncAgentActions: vi.fn() }));
vi.mock('./ActionsTab-shortcuts', () => ({ installActionShortcuts: vi.fn() }));
vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./AgentList', () => ({ AgentList: () => <p>the list</p> }));
vi.mock('./AgentPage', () => ({ AgentPage: () => <p>the page</p> }));
vi.mock('./ActionsTab', () => ({ ActionsTab: () => null }));
vi.mock('./InstructionsTab', () => ({ InstructionsTab: () => null }));
vi.mock('./MemoryTab', () => ({ MemoryTab: () => null }));
vi.mock('./OverviewTab', () => ({ OverviewTab: () => null }));
vi.mock('./SessionsTab', () => ({ SessionsTab: () => null }));
vi.mock('./SettingsTab', () => ({ SettingsTab: () => null }));
vi.mock('./SkillsTab', () => ({ SkillsTab: () => null }));
vi.mock('./TrialsTab', () => ({ TrialsTab: () => null }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));

import { agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { loadProjects } from '../../app/shell/projects';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { openAgentPage } from './agents-page';
import { agentTabs } from './agent-tabs';
import { agentsData, agentsOrder } from './agents-view-state';
import { installAgentProfiles } from './install';
import { installLearn } from './learn-open';
import { drafts } from './instructions-draft';
import { paintSessionAgent, SessionAgentMark, setAgentPageOpener, useAgentNow, watchAgents } from './session-agent';

let page: FakeApi;

beforeEach(() => {
  page = fakeApi();
  agentsData.set({ status: 'loading', rows: [], error: '' });
  agentTabs.set([]);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const session = { agentId: 'a1', agentName: 'Old name' };
const ready = (): void => agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
const mark = (): HTMLElement => must(document.querySelector<HTMLElement>('.agp-session-mark'));

test.each([undefined, {}, { agentId: '' }, { agentId: 4 }])('a session with no agent has no mark: %o', (row) => {
  const view = render(<SessionAgentMark session={row} size={14} />);
  expect(view.container).toBeEmptyDOMElement();
});

test('before the list is read the name the session kept is shown, without saying it was deleted', () => {
  render(<SessionAgentMark session={session} size={14} />);
  expect(mark()).toHaveAttribute('title', 'Agent: Old name');
  expect(mark()).not.toHaveClass('is-gone');
});

function Now({ id, name = 'Old name' }: Readonly<{ id: string | null; name?: string }>) {
  const now = useAgentNow(id, name);
  return <p title={now.title}>{`${now.name}: ${now.role}`}</p>;
}

test('over its sessions an agent has the name and the role it has now, else the name they kept', () => {
  const shown = (id: string | null, name?: string): [string | null, string | null] => {
    const view = render(<Now id={id} {...(name !== undefined && { name })} />);
    const line = must(view.container.querySelector('p'));
    const now: [string | null, string | null] = [line.textContent, line.getAttribute('title')];
    view.unmount();
    return now;
  };
  expect(shown('a1')).toEqual(['Old name: ', 'Agent: Old name']);
  expect(shown(null, 'No agent')).toEqual(['No agent: ', 'Sessions that no agent works in']);
  ready();
  const { name, role } = agentRow();
  expect(shown('a1')).toEqual([`${name}: ${role}`, `Agent: ${name}`]);
  expect(shown('gone')).toEqual(['Old name: ', 'Old name (deleted agent)']);
});

test('a deleted agent keeps its name and says so; one with no name is just Agent', () => {
  agentsData.set({ status: 'ready', rows: [], error: '' });
  const view = render(<SessionAgentMark session={session} size={14} />);
  expect(mark()).toHaveAttribute('title', 'Old name (deleted agent)');
  expect(mark()).toHaveClass('is-gone');
  view.rerender(<SessionAgentMark session={{ agentId: 'a1' }} size={14} />);
  expect(mark()).toHaveAttribute('title', 'Agent (deleted agent)');
});

test('a window with no agent pages shows the agent as it is now, with nothing to click', () => {
  ready();
  render(<SessionAgentMark session={session} size={14} />);
  expect(mark()).toHaveAttribute('title', 'Agent: Reviewer');
  expect(mark().tagName).toBe('SPAN');
});

test('in the main window a click opens the agent and does not reach the row under the mark', () => {
  ready();
  const open = vi.fn();
  const row = vi.fn();
  setAgentPageOpener(open);
  render(
    <div onClick={row}>
      <SessionAgentMark session={session} size={14} />
    </div>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Agent: Reviewer' }));
  expect(open).toHaveBeenCalledWith('a1');
  expect(row).not.toHaveBeenCalled();
});

test('a header gets one mark before the given element, and loses it with the agent', () => {
  ready();
  document.body.innerHTML = '<header><i></i></header>';
  const header = must(document.querySelector('header'));
  const title = must(header.querySelector('i'));
  act(() => paintSessionAgent(header, title, null));
  expect(header.children).toHaveLength(1);
  act(() => paintSessionAgent(header, title, session));
  act(() => paintSessionAgent(header, title, session, 20));
  expect(header.querySelectorAll('.agp-session-agent')).toHaveLength(1);
  expect(header.firstElementChild).toHaveClass('agp-session-agent');
  act(() => paintSessionAgent(header, title, {}));
  expect(header.querySelector('.agp-session-agent')).toBeNull();
  return Promise.resolve();
});

test('a window without the Agents tab reads the agents once and at every change', async () => {
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow()]);
  watchAgents();
  watchAgents();
  await act(async () => {});
  expect(page.api.getAgentProfiles).toHaveBeenCalledTimes(1);
  expect(page.listeners('onAgentProfilesChanged')).toBe(1);
  await act(() => {
    page.emit('onAgentProfilesChanged', null);
    return Promise.resolve();
  });
  expect(page.api.getAgentProfiles).toHaveBeenCalledTimes(2);
});

test.each([
  ['project', () => setProjectWindowInfo({})],
  ['session', () => setSessionWindowInfo({ sessionId: 's' })],
])('a %s window gets no Agents tab', (_, arrange) => {
  arrange();
  installAgentProfiles();
  expect(installLearn).toHaveBeenCalledWith(null);
  expect(agentTabs.get()).toEqual([]);
  expect(page.api.onOpenAgentPage).not.toHaveBeenCalled();
});

async function mainWindow(): Promise<HTMLSelectElement> {
  document.body.innerHTML = '<div id="agents-content"></div><div id="agent-viewer-body"></div><select id="agents-order-select"><option value="recent">r</option><option value="name">n</option></select>';
  localStorage.setItem('agentsOrder', 'name');
  localStorage.setItem('agentInstructionDrafts', JSON.stringify({ a1: { text: 't', base: 'b' } }));
  await act(() => {
    installAgentProfiles();
    return Promise.resolve();
  });
  return must(document.querySelector('select'));
}

test('the main window gets the tab: its list, its page, its tabs, the kept order and drafts', async () => {
  const combo = await mainWindow();
  expect(document.getElementById('agents-content')).toHaveTextContent('the list');
  expect(document.getElementById('agent-viewer-body')).toHaveTextContent('the page');
  expect(agentTabs.get().map((tab) => tab.id)).toEqual(['overview', 'instructions', 'memory', 'skills', 'actions', 'trials', 'sessions', 'settings']);
  const figures = agentTabs.get().flatMap((tab) => (tab.figure ? [tab.figure(agentRow({ figures: { memory: 1, skills: 2, actions: 3, sessions: 4 } }))] : []));
  expect(figures).toEqual([1, 2, 3, 4]);
  expect(combo.value).toBe('name');
  expect([...drafts.get().keys()]).toEqual(['a1']);
  fireEvent.change(combo, { target: { value: 'recent' } });
  expect(agentsOrder.get()).toBe('recent');
});

test('a notification about an agent opens its page on the tab it names', async () => {
  await mainWindow();
  page.emit('onOpenAgentPage', 'summary');
  expect(openAgentPage).not.toHaveBeenCalled();
  page.emit('onOpenAgentPage', 'a1/memory');
  expect(openAgentPage).toHaveBeenLastCalledWith('a1', 'memory');
});

test('the rows of the sessions are read again when an agent is renamed or deleted, not when the list is first read', async () => {
  vi.mocked(loadProjects).mockClear();
  await mainWindow();
  ready();
  expect(loadProjects).not.toHaveBeenCalled();
  agentsData.set({ status: 'ready', rows: [agentRow({ name: 'Renamed' })], error: '' });
  const calls = vi.mocked(loadProjects).mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  agentsData.set({ status: 'ready', rows: [agentRow({ name: 'Renamed', role: 'other' })], error: '' });
  agentsData.set({ status: 'error', rows: [], error: 'x' });
  expect(loadProjects).toHaveBeenCalledTimes(calls);
});

test('without the order box the tab is installed all the same', () => {
  document.body.innerHTML = '<div id="agents-content"></div><div id="agent-viewer-body"></div><div id="agents-order-select"></div>';
  expect(() => act(() => installAgentProfiles())).not.toThrow();
});
