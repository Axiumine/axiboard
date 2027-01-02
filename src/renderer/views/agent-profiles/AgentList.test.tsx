// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the Agents tab: what it says while it cannot show agents, their order and sections, the search, the rows
// with their dots, the drawer of sessions, and the number on the tab.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// First: what a click leads to is a double.
import '../../../../testing/agent-list-mocks';

import { wireAgents } from '../../app/wire/agents';
import { agent, agentRow, agentSession, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { busyChanges } from '../../app/shell/busy-changes';
import { openInApp } from '../../app/shell/open-in-app';
import { app, sessionBusyState, sessionMap } from '../../app/shell/state';
import { setSessionAwaiting } from '../../state/session-awaiting';
import { closeContextMenu } from '../../ui/context-menu';
import { tabFigures } from '../sidebar/tab-figures';
import { AgentList } from './AgentList';
import { agentColor, agentIcon } from './agent-look';
import { openAgentPage } from './agents-page';
import { loadAgents, useAgentProfile } from './agents-store';
import { agentCatalog, agentsList } from './catalog-state';
import { agentsData, agentsOrder, agentsQuery, hasAgent, loadAgentsOrder, selectedAgentId, setAgentQuery, setAgentsOrder } from './agents-view-state';

wireAgents();

let page: FakeApi;

beforeEach(() => {
  page = fakeApi();
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  app.cachedProjectTreeAll = { projects: [project('p1', 'Fernwood Shop')] };
  agentsData.set({ status: 'loading', rows: [], error: '' });
  agentsQuery.set('');
  agentsOrder.set('recent');
  selectedAgentId.set(null);
  agentCatalog.set(null);
  agentsList.set(null);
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

const names = (): string[] => [...document.querySelectorAll('.proj-name')].map((node) => must(node.textContent));
const sections = (): string[] => [...document.querySelectorAll('.proj-section')].map((node) => must(node.textContent).trim());
const rowOf = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-agent-id="${id}"]`));

async function show(rows: unknown): Promise<void> {
  must(page.api.getAgentProfiles).mockResolvedValue(rows);
  render(<AgentList />);
  await act(async () => {});
}

test('says it reads the agents until main answers', () => {
  page.api.getAgentProfiles = vi.fn(() => new Promise(() => {}));
  render(<AgentList />);
  expect(screen.getByText('Loading agents…')).toBeInTheDocument();
  return Promise.resolve();
});

test('says why the agents could not be read and reads them again on Retry', async () => {
  page.api.getAgentProfiles = vi.fn().mockRejectedValueOnce(new Error('database is locked')).mockResolvedValue([agentRow()]);
  render(<AgentList />);
  await act(async () => {});
  expect(screen.getByRole('alert')).toHaveTextContent('The agents could not be read. database is locked');
  await act(() => Promise.resolve(fireEvent.click(screen.getByText('Retry'))));
  expect(names()).toEqual(['Reviewer']);
});

test('an answer that is no list is an error, and keeps the agents read before', async () => {
  page.api.getAgentProfiles = vi.fn().mockResolvedValue([agentRow()]);
  await loadAgents();
  page.api.getAgentProfiles.mockResolvedValue({ error: 'no' });
  await loadAgents();
  expect(agentsData.get()).toEqual({ status: 'error', rows: [agentRow()], error: 'No answer' });
});

test('an older read that answers late does not replace a newer one', async () => {
  const answers: ((value: unknown) => void)[] = [];
  const fails: ((error: Error) => void)[] = [];
  page.api.getAgentProfiles = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        answers.push(resolve);
        fails.push(reject);
      }),
  );
  const first = loadAgents();
  const second = loadAgents();
  const third = loadAgents();
  must(answers[2])([agentRow({ name: 'Newest' })]);
  await third;
  must(answers[0])([agentRow({ name: 'Oldest' })]);
  must(fails[1])(new Error('late failure'));
  await Promise.all([first, second]);
  expect(agentsData.get().status).toBe('ready');
  expect(agentsData.get().rows.map((row) => row.name)).toEqual(['Newest']);
});

test('with no agent it says what an agent is, and the tab has no number', async () => {
  await show([]);
  expect(screen.getByText(/No agent yet/)).toBeInTheDocument();
  expect(tabFigures.get().agents ?? '').toBe('');
});

test('reads the list again when an agent changes', async () => {
  await show([agentRow()]);
  page.api.getAgentProfiles?.mockResolvedValue([agentRow({ name: 'Renamed' })]);
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  expect(names()).toEqual(['Renamed']);
});

test('orders by activity then by last change, splits scheduled and archived, and counts the active ones on the tab', async () => {
  await show([
    agentRow({ id: 'old', name: 'Old', updatedAt: '2026-01-01' }),
    agentRow({ id: 'new', name: 'New', updatedAt: '2026-02-01' }),
    agentRow({ id: 'tie-b', name: 'Beta', updatedAt: '2025-01-01' }),
    agentRow({ id: 'tie-a', name: 'Alpha', updatedAt: '2025-01-01' }),
    agentRow({ id: 'busy', name: 'Busy', updatedAt: '2024-01-01', figures: { running: 1 } }),
    agentRow({ id: 'cron', name: 'Cron', scheduled: true }),
    agentRow({ id: 'gone', name: 'Gone', status: 'archived' }),
  ]);
  expect(names()).toEqual(['Busy', 'New', 'Old', 'Alpha', 'Beta', 'Cron']);
  expect(sections()).toEqual(['Your agents', 'On a schedule', 'Archived 1']);
  expect(tabFigures.get().agents).toBe('6');
  expect(rowOf('cron').querySelector('[title="On a schedule"]')).not.toBeNull();
});

test('the order by name is kept for the next time', async () => {
  setAgentsOrder('name');
  agentsOrder.set('recent');
  loadAgentsOrder();
  expect(agentsOrder.get()).toBe('name');
  await show([agentRow({ id: 'b', name: 'Beta', updatedAt: '2026-05-01' }), agentRow({ id: 'a', name: 'Alpha' })]);
  expect(names()).toEqual(['Alpha', 'Beta']);
  setAgentsOrder('something else');
  expect(agentsOrder.get()).toBe('recent');
  loadAgentsOrder();
  expect(agentsOrder.get()).toBe('recent');
});

test('the search keeps agents by name or purpose, opens Archived, and says when nothing matches', async () => {
  await show([agentRow({ id: 'a', name: 'Writer', role: 'Docs' }), agentRow({ id: 'b', name: 'Tester', role: 'Runs checks', status: 'archived' })]);
  act(() => setAgentQuery('  CHECKS '));
  expect(names()).toEqual(['Tester']);
  act(() => setAgentQuery('nobody'));
  expect(screen.getByText('No agent of this list matches your search.')).toBeInTheDocument();
});

test('Archived is closed until it is opened', async () => {
  await show([agentRow({ id: 'b', name: 'Tester', status: 'archived' })]);
  expect(names()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /Archived/ }));
  expect(names()).toEqual(['Tester']);
  expect(rowOf('b').querySelector('.agp-new')).toBeNull();
});

test('selects the first active agent, leaving those on a schedule for last, and another once it is gone', async () => {
  await show([agentRow({ id: 'cron', scheduled: true, updatedAt: '2026-09-01' }), agentRow({ id: 'plain' }), agentRow({ id: 'gone', status: 'archived' })]);
  expect(selectedAgentId.get()).toBe('plain');
  page.api.getAgentProfiles?.mockResolvedValue([agentRow({ id: 'cron', scheduled: true })]);
  await act(() => {
    page.emit('onAgentProfilesChanged', null);
    return Promise.resolve();
  });
  expect(selectedAgentId.get()).toBe('cron');
  page.api.getAgentProfiles?.mockResolvedValue([agentRow({ id: 'gone', status: 'archived' })]);
  await act(() => {
    page.emit('onAgentProfilesChanged', null);
    return Promise.resolve();
  });
  expect(selectedAgentId.get()).toBeNull();
});

test('a row says what the agent runs on and has learned', async () => {
  await show([agentRow({ id: 'a', effort: 'high', figures: { memory: 1, skills: 2 } }), agentRow({ id: 'b', model: '', figures: { memory: 3, skills: 1 } })]);
  expect(rowOf('a').querySelector('.proj-sub')).toHaveTextContent('opus · high · 1 memory · 2 skills');
  expect(rowOf('b').querySelector('.proj-sub')).toHaveTextContent('default model · 3 memories · 1 skill');
});

test('the dot says Needs you, Working, Awaiting or Open, as its sessions are', async () => {
  sessionMap().set('s1', { sessionId: 's1', agentId: 'works' });
  await show([agentRow({ id: 'asks', figures: { attention: 2, running: 3 } }), agentRow({ id: 'works', figures: { running: 1 } }), agentRow({ id: 'open', figures: { running: 4 } })]);
  const dot = (id: string): string => `${must(rowOf(id).querySelector('.proj-dot')).getAttribute('title')} ${rowOf(id).querySelector('.proj-count')?.textContent}`;
  expect(dot('asks')).toBe('Needs you 2');
  expect(dot('works')).toBe('Open 1');
  act(() => {
    setSessionAwaiting('s1', { since: 1, until: 2, for: [] }, null);
    busyChanges.set(busyChanges.get() + 1);
  });
  expect(dot('works')).toBe('Awaiting 1');
  act(() => {
    sessionBusyState.set('s1', true);
    busyChanges.set(busyChanges.get() + 1);
  });
  expect(dot('works')).toBe('Working 1');
  expect(dot('open')).toBe('Open 4');
  setSessionAwaiting('s1', null, null);
});

test('a row opens its agent by click, Enter and Space, but not by another key or a key on its buttons', async () => {
  await show([agentRow()]);
  fireEvent.click(rowOf('a1'));
  fireEvent.keyDown(rowOf('a1'), { key: 'Enter' });
  fireEvent.keyDown(rowOf('a1'), { key: ' ' });
  fireEvent.keyDown(rowOf('a1'), { key: 'x' });
  fireEvent.keyDown(must(rowOf('a1').querySelector('.proj-expand')), { key: 'Enter' });
  expect(vi.mocked(openAgentPage).mock.calls).toEqual([['a1'], ['a1'], ['a1']]);
});

test('the button of a row starts a session without opening the agent', async () => {
  app.cachedProjectTree = { projects: [] };
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  await show([agentRow()]);
  fireEvent.click(screen.getByRole('button', { name: 'New session with Reviewer' }));
  expect(alert).toHaveBeenCalledWith('Add a project first: a session starts in a project.');
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('the drawer lists the last three sessions, with their state, and leads to all of them', async () => {
  page.api.getAgentSessions = vi.fn().mockResolvedValue({
    rows: [agentSession({ sessionId: 's1', attention: true }), agentSession({ sessionId: 's2', running: true, title: '', projectId: null }), agentSession({ sessionId: 's3', cli: null }), agentSession({ sessionId: 's4' })],
    total: 9,
  });
  await show([agentRow()]);
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Sessions of Reviewer' }))));
  const lines = [...document.querySelectorAll<HTMLElement>('.pane-session')];
  expect(lines.map((line) => line.dataset.sessionId)).toEqual(['s1', 's2', 's3']);
  expect(lines[0]).toHaveClass('needs-attention');
  expect(must(lines[0]).querySelector('.pane-dot')).toHaveClass('needs-attention');
  expect(must(lines[1]).querySelector('.pane-dot')).toHaveClass('running');
  expect(lines[1]).toHaveTextContent('New session');
  expect(lines[0]).toHaveTextContent('Fernwood Shop');
  expect(must(lines[2]).querySelector('.pane-cli-icon')).toBeNull();
  fireEvent.click(must(lines[0]));
  fireEvent.keyDown(must(lines[1]), { key: 'Enter' });
  expect(vi.mocked(openInApp).mock.calls).toEqual([[{ kind: 'session', sessionId: 's1' }], [{ kind: 'session', sessionId: 's2' }]]);
  fireEvent.click(screen.getByText('All 9 sessions'));
  expect(openAgentPage).toHaveBeenLastCalledWith('a1', 'sessions');
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Sessions of Reviewer' }))));
  expect(document.querySelector('.proj-drawer')).toBeNull();
});

test('an empty drawer and one that could not be read say which', async () => {
  await show([agentRow({ id: 'a1' }), agentRow({ id: 'a2', name: 'Other' })]);
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Sessions of Reviewer' }))));
  expect(screen.getByText('No session yet.')).toBeInTheDocument();
  page.api.getAgentSessions = vi.fn().mockResolvedValue({ error: 'not allowed' });
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Sessions of Other' }))));
  expect(screen.getByText('not allowed')).toBeInTheDocument();
});

test('New agent offers a blank one and the ready ones', async () => {
  page.api.getAgentTemplates = vi.fn().mockResolvedValue([{ id: 't1', name: 'Code reviewer', text: 'Reads diffs', icon: 'check', color: 'blue' }]);
  await show([]);
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: /New agent/ }))));
  expect([...document.querySelectorAll('.ctx-label')].map((node) => node.textContent)).toContain('Code reviewer');
});

test('a name this version does not know gets the usual icon and color', () => {
  expect(agentIcon('rocket', 12)).toBe(agentIcon('sparkle', 12));
  expect(agentColor('mauve')).toBe(agentColor('indigo'));
});

test('whether an agent exists is not said before the list is read', () => {
  expect(hasAgent('a1')).toBe(true);
  agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
  expect(hasAgent('a1')).toBe(true);
  expect(hasAgent('zz')).toBe(false);
  expect(hasAgent('catalog:economist')).toBe(true);
  return Promise.resolve();
});

function Profile({ id }: Readonly<{ id: string }>) {
  const { profile, error, reload } = useAgentProfile(id);
  return (
    <button type="button" onClick={reload}>
      {profile?.name ?? error}|
    </button>
  );
}

test('one profile says when it is gone, refused or unreadable, and never shows the agent picked before', async () => {
  const answers = new Map<string, (value: unknown) => void>();
  page.api.getAgentProfile = vi.fn((id) => new Promise((resolve) => answers.set(String(id), resolve)));
  const view = render(<Profile id="a1" />);
  await act(() => {
    must(answers.get('a1'))(agent());
    return Promise.resolve();
  });
  expect(view.container).toHaveTextContent('Reviewer|');
  view.rerender(<Profile id="a2" />);
  expect(view.container.textContent).toBe('|');
  await act(() => {
    must(answers.get('a2'))(null);
    return Promise.resolve();
  });
  expect(view.container).toHaveTextContent('This agent is no longer there.|');
  view.rerender(<Profile id="a3" />);
  await act(() => {
    must(answers.get('a3'))({ error: 'not for you' });
    return Promise.resolve();
  });
  expect(view.container).toHaveTextContent('not for you|');
  page.api.getAgentProfile.mockRejectedValue(new Error('broken'));
  await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button'))));
  expect(view.container).toHaveTextContent('broken|');
});

test('a profile is read again when it changes, not when another one does, and a late answer is dropped', async () => {
  let late: (value: unknown) => void = () => {};
  page.api.getAgentProfile = vi.fn().mockResolvedValue(agent());
  const view = render(<Profile id="a1" />);
  await act(async () => {});
  await act(() => {
    page.emit('onAgentProfilesChanged', 'other');
    return Promise.resolve();
  });
  expect(page.api.getAgentProfile).toHaveBeenCalledTimes(1);
  page.api.getAgentProfile.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  view.unmount();
  await act(() => {
    late(agent({ name: 'Late' }));
    return Promise.resolve();
  });
  expect(view.container.textContent).toBe('');
});
