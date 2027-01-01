// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Squads list of the Agents tab: what a row and its drawer say, New squad… in the project picked, the editor over
// its page of Settings, and the squads that cannot be read.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../palette/settings-commands', async (orig) => ({ ...(await orig<object>()), openSettingsPage: vi.fn(() => Promise.resolve(true)) }));
vi.mock('../schedules/squad-dialog', () => ({ showSquadDialog: vi.fn() }));

import { wireAgents } from '../../app/wire/agents';
import { agentRow, catalogList, fakeApi, project, squadMember, squadRow, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { app } from '../../app/shell/state';
import { closeContextMenu } from '../../ui/context-menu';
import { openSettingsPage } from '../palette/settings-commands';
import { showSquadDialog } from '../schedules/squad-dialog';
import { AgentList } from './AgentList';
import { agentCatalog, agentsList, loadAgentsList } from './catalog-state';
import { agentsData, agentsQuery, selectedAgentId } from './agents-view-state';
import { squadsData } from './squads-store';

wireAgents();

let page: FakeApi;
const own = squadRow({ id: 'mine', name: 'My squad', purpose: 'Does my things', origin: 'own', problem: 'An agent has its name.', members: [squadMember('api-tester', 'API Tester', { problem: 'It is archived.' }), squadMember('financial-analyst', 'Financial Analyst')] });
const answer = (squads = [squadRow(), own]) => ({ squads, changedDefaults: 0, leadCli: 'claude' });

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentCatalog).mockResolvedValue(catalogList());
  must(page.api.getAgentSquads).mockResolvedValue(answer());
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  app.cachedProjectTreeAll = app.cachedProjectTree;
  agentsData.set({ status: 'loading', rows: [], error: '' });
  squadsData.set({ state: null, error: '' });
  agentsQuery.set('');
  selectedAgentId.set(null);
  agentCatalog.set(null);
  localStorage.setItem('agentsList', 'squads');
  loadAgentsList();
  vi.mocked(showSquadDialog).mockClear();
  vi.mocked(openSettingsPage).mockClear();
});

afterEach(() => {
  closeContextMenu();
  cleanup();
  document.body.innerHTML = '';
  localStorage.clear();
  agentsList.set(null);
});

const flush = (): Promise<void> => act(async () => {});
const show = async (): Promise<void> => {
  render(<AgentList />);
  await flush();
};
const rowOf = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-squad-id="${id}"]`));
const press = async (element: Element): Promise<void> => {
  fireEvent.click(element);
  await flush();
};
const start = (name: string): HTMLElement => screen.getByRole('button', { name: `New squad: ${name}` });

test('the list that was kept opens with the squads, how many they are, and what each is for', async () => {
  await show();
  expect(screen.getByRole('tab', { name: /Squads/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tab', { name: /Squads/ })).toHaveTextContent('Squads 2');
  expect(rowOf('figures-squad')).toHaveTextContent('Figures squadChecks the figures');
  expect(within(rowOf('mine')).queryByRole('button', { name: /New squad/ })).toBeNull();
});

test('a row opens on its members with their parts, and on what keeps one from working', async () => {
  await show();
  await press(within(rowOf('figures-squad')).getByRole('button', { name: /Figures squad Checks|Figures squadChecks/ }));
  expect(screen.getByText('2 members · 2 sessions at most')).toBeVisible();
  expect(screen.getByText('Reads them')).toBeVisible();
  expect(screen.getByText('What API Tester does')).toBeVisible();
  await press(within(rowOf('mine')).getByRole('button', { name: /My squad/ }));
  expect(screen.getByText('An agent has its name.')).toBeVisible();
  expect(screen.getByText('API Tester: It is archived.')).toBeVisible();
});

test('New squad… opens on the squad: at once with one project, else in the one picked, and never without one', async () => {
  await show();
  await press(start('Figures squad'));
  expect(vi.mocked(showSquadDialog).mock.calls.map(([{ id }, squad]) => [id, squad])).toEqual([['p1', 'figures-squad']]);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Alder Clinic')] };
  await press(start('Figures squad'));
  await press(screen.getByText('Alder Clinic'));
  expect(vi.mocked(showSquadDialog).mock.lastCall?.[0]).toMatchObject({ id: 'p2' });
  app.cachedProjectTree = { projects: [] };
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  await press(start('Figures squad'));
  expect(alert).toHaveBeenCalledOnce();
  expect(showSquadDialog).toHaveBeenCalledTimes(2);
});

test('Edit… goes to the page of Settings and opens the editor there', async () => {
  await show();
  await press(within(rowOf('figures-squad')).getByRole('button', { name: /Checks the figures/ }));
  await press(screen.getByRole('button', { name: 'Edit…' }));
  expect(openSettingsPage).toHaveBeenCalledWith('squads');
  expect(screen.getByRole('dialog')).toHaveTextContent('Figures squad');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the search is of the squads too, and an empty list says what they are', async () => {
  await show();
  act(() => agentsQuery.set('mine nothing'));
  expect(screen.getByText('No squad matches your search.')).toBeVisible();
  act(() => agentsQuery.set(''));
  must(page.api.getAgentSquads).mockResolvedValue(answer([]));
  act(() => page.emit('onAgentSquadsChanged'));
  await flush();
  expect(screen.getByText(/A squad is a group of agents for one goal/)).toBeVisible();
});

test('squads that cannot be read say why, and are asked for again', async () => {
  let refuse: (error: Error) => void = () => {};
  must(page.api.getAgentSquads).mockImplementation(() => new Promise((_resolve, reject) => (refuse = reject)));
  await show();
  expect(screen.getByText('Reading the squads…')).toBeVisible();
  act(() => refuse(new Error('No disk')));
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('The squads could not be read. No disk');
  must(page.api.getAgentSquads).mockResolvedValue(answer());
  await press(screen.getByRole('button', { name: 'Retry' }));
  expect(rowOf('mine')).toBeVisible();
});

test('a change of an agent reads the squads again; what was refused, or came late, changes nothing on screen', async () => {
  await show();
  must(page.api.getAgentSquads).mockResolvedValueOnce({ error: 'Busy' });
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow()]);
  act(() => page.emit('onAgentProfilesChanged', null));
  await flush();
  expect(squadsData.get()).toMatchObject({ error: 'Busy', state: { leadCli: 'claude' } });
  let late: (value: unknown) => void = () => {};
  must(page.api.getAgentSquads).mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
  act(() => page.emit('onAgentSquadsChanged'));
  act(() => page.emit('onAgentSquadsChanged'));
  await flush();
  act(() => late(answer([])));
  await flush();
  expect(squadsData.get().state?.squads).toHaveLength(2);
});
