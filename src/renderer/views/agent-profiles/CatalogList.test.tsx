// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two lists of the Agents tab: which opens first and is kept, the areas of the catalog, the search in both, a new
// session with a ready agent, and where an agent goes once it works or is deleted.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: vi.fn() }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));

import { wireAgents } from '../../app/wire/agents';
import { agent, agentRow, catalogList, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { closeContextMenu } from '../../ui/context-menu';
import { AgentList } from './AgentList';
import { openAgentPage } from './agents-page';
import { agentCatalog, agentsList, loadAgentsList, openAreas } from './catalog-state';
import { agentsData, agentsOrder, agentsQuery, selectedAgentId, setAgentQuery } from './agents-view-state';

wireAgents();

let page: FakeApi;

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentCatalog).mockResolvedValue(catalogList());
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  app.cachedProjectTreeAll = app.cachedProjectTree;
  agentsData.set({ status: 'loading', rows: [], error: '' });
  agentsQuery.set('');
  agentsOrder.set('recent');
  selectedAgentId.set(null);
  agentCatalog.set(null);
  agentsList.set(null);
  openAreas.set(new Set());
  localStorage.clear();
  vi.mocked(openAgentPage).mockReset();
  vi.mocked(openAgentPage).mockImplementation((id) => selectedAgentId.set(id));
  vi.mocked(launchNewSession).mockClear();
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  closeContextMenu();
  cleanup();
  document.body.innerHTML = '';
});

const unused = { firstUsedAt: null };
const flush = (): Promise<void> => act(async () => {});
const tab = (name: RegExp): HTMLElement => screen.getByRole('tab', { name });
const names = (): string[] => [...document.querySelectorAll('.proj-name')].map((node) => must(node.textContent));
const area = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
const catalogRowOf = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-catalog-id="${id}"]`));
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
  await flush();
};

async function show(rows: unknown = []): Promise<void> {
  must(page.api.getAgentProfiles).mockResolvedValue(rows);
  render(<AgentList />);
  await flush();
}

/** Main says the agents changed, and these are what it has now. */
async function change(rows: unknown): Promise<void> {
  must(page.api.getAgentProfiles).mockResolvedValue(rows);
  await act(() => {
    page.emit('onAgentProfilesChanged', null);
    return Promise.resolve();
  });
  await flush();
}

test('with no agent used yet Catalog opens, each tab with its count and the panel named by its tab', async () => {
  await show();
  expect(screen.getByRole('tablist', { name: 'Agents' })).toBeInTheDocument();
  expect(tab(/Catalog/)).toHaveTextContent('Catalog 2');
  expect(tab(/Used/)).toHaveTextContent('Used 0');
  expect(tab(/Catalog/)).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Catalog 2' })).toHaveAttribute('id', tab(/Catalog/).getAttribute('aria-controls'));
  expect(selectedAgentId.get()).toBeNull();
});

test('Used opens first once an agent has worked, with that agent picked', async () => {
  await show([agentRow({ name: 'Worker' }), agentRow({ id: 'a2', name: 'Fresh', ...unused })]);
  expect(tab(/Used/)).toHaveAttribute('aria-selected', 'true');
  expect(tab(/Catalog/)).toHaveTextContent('Catalog 3');
  expect(names()).toEqual(['Worker']);
  expect(selectedAgentId.get()).toBe('a1');
});

test('the list picked by hand is kept for the next time', async () => {
  await show([agentRow()]);
  await press(tab(/Catalog/));
  expect(tab(/Catalog/)).toHaveAttribute('aria-selected', 'true');
  cleanup();
  agentsList.set(null);
  selectedAgentId.set(null);
  loadAgentsList();
  expect(agentsList.get()).toBe('catalog');
  await show([agentRow()]);
  expect(tab(/Catalog/)).toHaveAttribute('aria-selected', 'true');
  expect(selectedAgentId.get()).toBeNull();
});

test('an area is closed until it is opened, and the own agents never used are open until closed', async () => {
  await show([agentRow({ name: 'Draft', ...unused })]);
  expect(names()).toEqual(['Draft']);
  expect(area(/Finance/)).toHaveAttribute('aria-expanded', 'false');
  expect(area(/Finance/)).toHaveTextContent('Finance 1');
  await press(area(/Finance/));
  expect(names()).toEqual(['Draft', 'Financial Analyst']);
  await press(area(/Finance/));
  await press(area(/Yours, not used yet/));
  expect(names()).toEqual([]);
});

test('the search opens what it finds in the catalog and narrows both tabs, and says when a list has nothing', async () => {
  await show([agentRow({ name: 'Route checker', role: 'Watches routes' })]);
  await press(tab(/Catalog/));
  act(() => setAgentQuery('route'));
  expect(names()).toEqual(['API Tester']);
  expect(tab(/Catalog/)).toHaveTextContent('Catalog 1');
  expect(tab(/Used/)).toHaveTextContent('Used 1');
  await press(tab(/Used/));
  expect(names()).toEqual(['Route checker']);
  act(() => setAgentQuery('nobody'));
  expect(screen.getByText('No agent of this list matches your search.')).toBeInTheDocument();
  await press(tab(/Catalog/));
  expect(screen.getByText('No agent of this list matches your search.')).toBeInTheDocument();
});

test('each list says why it is empty', async () => {
  await show([agentRow({ catalogId: 'financial-analyst' }), agentRow({ id: 'a2', catalogId: 'api-tester' })]);
  await press(tab(/Catalog/));
  expect(screen.getByText(/Every ready agent has worked/)).toBeInTheDocument();
  await change([]);
  await press(tab(/Used/));
  expect(screen.getByText(/No agent has worked yet/)).toBeInTheDocument();
});

test('a catalog that cannot be read, or is refused, leaves the agents of the user', async () => {
  must(page.api.getAgentCatalog).mockRejectedValue(new Error('unreadable'));
  await show([agentRow({ name: 'Draft', ...unused })]);
  expect(names()).toEqual(['Draft']);
  cleanup();
  agentCatalog.set(null);
  must(page.api.getAgentCatalog).mockResolvedValue({ error: 'not allowed' });
  await show();
  expect(screen.getByText(/No agent yet/)).toBeInTheDocument();
});

test('a ready agent is picked by click and keyboard, and marked as the one on screen', async () => {
  await show();
  await press(area(/Finance/));
  const row = catalogRowOf('financial-analyst');
  expect(row).toHaveAttribute('tabindex', '0');
  fireEvent.keyDown(row, { key: 'x' });
  fireEvent.keyDown(must(row.querySelector('.agp-new')), { key: 'Enter' });
  expect(openAgentPage).not.toHaveBeenCalled();
  await act(() => Promise.resolve(fireEvent.keyDown(row, { key: 'Enter' })));
  fireEvent.keyDown(row, { key: ' ' });
  await press(row);
  expect(vi.mocked(openAgentPage).mock.calls).toEqual([['catalog:financial-analyst'], ['catalog:financial-analyst'], ['catalog:financial-analyst']]);
  expect(catalogRowOf('financial-analyst')).toHaveClass('selected');
  expect(selectedAgentId.get()).toBe('catalog:financial-analyst');
});

test('New session of a ready agent makes it the user’s and then starts, without opening its page', async () => {
  await show();
  await press(area(/Finance/));
  must(page.api.adoptCatalogAgent).mockResolvedValue(agent({ id: 'n1', catalogId: 'financial-analyst', ...unused }));
  await press(screen.getByRole('button', { name: 'New session with Financial Analyst' }));
  expect(page.api.adoptCatalogAgent).toHaveBeenCalledWith('financial-analyst');
  expect(launchNewSession).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1' }), expect.objectContaining({ agentProfileId: 'n1' }));
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('with several projects the menu opens under the button that was pressed, though its row is drawn again', async () => {
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API')] };
  await show();
  await press(area(/Finance/));
  const adopted = agentRow({ id: 'n1', name: 'Financial Analyst', catalogId: 'financial-analyst', ...unused });
  must(page.api.adoptCatalogAgent).mockImplementation(() => {
    must(page.api.getAgentProfiles).mockResolvedValue([adopted]);
    return Promise.resolve(agent({ id: 'n1', catalogId: 'financial-analyst', ...unused }));
  });
  const button = screen.getByRole('button', { name: 'New session with Financial Analyst' });
  // As in a browser: a button that is no longer on the page has no place.
  const at = (top: number): DOMRect => ({ left: 40, top, right: 60, bottom: top + 20, width: 20, height: 20, x: 40, y: top, toJSON: () => ({}) });
  button.getBoundingClientRect = () => (button.isConnected ? at(200) : at(0));
  await press(button);
  expect(button.isConnected).toBe(false);
  const menu = must(document.querySelector<HTMLElement>('.ctx-menu'));
  expect(menu).toHaveTextContent('Tidewater API');
  expect(parseInt(menu.style.top, 10)).toBeGreaterThanOrEqual(220);
});

test('an agent that cannot be made says why and starts nothing', async () => {
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  await show();
  await press(area(/Finance/));
  must(page.api.adoptCatalogAgent).mockResolvedValue({ error: 'The catalog entry is gone' });
  await press(screen.getByRole('button', { name: 'New session with Financial Analyst' }));
  expect(alert).toHaveBeenCalledWith('The catalog entry is gone');
  expect(launchNewSession).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('a ready agent that is made takes its place in the area, and moves to Used the first time it works', async () => {
  await show();
  await press(area(/Finance/));
  await press(catalogRowOf('financial-analyst'));
  const adopted = agentRow({ id: 'n1', name: 'Financial Analyst', catalogId: 'financial-analyst', ...unused });
  await change([adopted]);
  expect(document.querySelector('[data-catalog-id="financial-analyst"]')).toBeNull();
  expect(must(document.querySelector('[data-agent-id="n1"]'))).toHaveClass('selected');
  expect(selectedAgentId.get()).toBe('catalog:financial-analyst');
  expect(tab(/Catalog/)).toHaveAttribute('aria-selected', 'true');
  await change([{ ...adopted, firstUsedAt: '2026-02-01T00:00:00.000Z' }]);
  expect(tab(/Used/)).toHaveAttribute('aria-selected', 'true');
  expect(selectedAgentId.get()).toBe('n1');
  expect(must(document.querySelector('[data-agent-id="n1"]'))).toHaveClass('selected');
});

test('a used agent that is deleted goes back to the catalog, with nothing of it left', async () => {
  await show([agentRow({ id: 'n1', name: 'Financial Analyst', catalogId: 'financial-analyst' })]);
  expect(tab(/Catalog/)).toHaveTextContent('Catalog 1');
  await change([]);
  expect(tab(/Catalog/)).toHaveTextContent('Catalog 2');
  expect(tab(/Used/)).toHaveTextContent('Used 0');
  expect(selectedAgentId.get()).toBeNull();
  await press(tab(/Catalog/));
  await press(area(/Finance/));
  expect(catalogRowOf('financial-analyst')).toBeInTheDocument();
});

test('“From the catalog…” shows the Catalog list with no agent picked, though Used was on screen', async () => {
  await show([agentRow()]);
  expect(selectedAgentId.get()).toBe('a1');
  await act(() => {
    selectedAgentId.set('catalog:');
    return Promise.resolve();
  });
  await flush();
  expect(tab(/Catalog/)).toHaveAttribute('aria-selected', 'true');
  expect(selectedAgentId.get()).toBeNull();
});

test('an own agent that never worked has its drawer of sessions in the catalog too', async () => {
  await show([agentRow({ name: 'Draft', ...unused })]);
  const drawer = screen.getByRole('button', { name: 'Sessions of Draft' });
  await press(drawer);
  expect(screen.getByText('No session yet.')).toBeInTheDocument();
  await press(drawer);
  expect(document.querySelector('.proj-drawer')).toBeNull();
});
