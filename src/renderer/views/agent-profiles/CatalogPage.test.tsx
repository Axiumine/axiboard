// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a ready agent: what it says of it and where it comes from, its texts read only when opened, and what each
// button does once the agent is the user's.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));

import { wireAgents } from '../../app/wire/agents';
import { agent, catalogAgent, catalogList, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { closeContextMenu } from '../../ui/context-menu';
import { registerAgentAction } from './agent-actions';
import { AgentPage } from './AgentPage';
import { openAgentPage } from './agents-page';
import { agentCatalog } from './catalog-state';
import { agentsData, selectedAgentId } from './agents-view-state';

wireAgents();

let page: FakeApi;
const asked = vi.fn();
let unregister: () => void;

const skill = (over: Record<string, unknown> = {}) => ({ name: 'ledger-checks', description: 'Before closing a month', source: 'https://example.com/fernwood/skills/ledger-checks', license: 'MIT', files: [], ...over });

beforeEach(() => {
  page = fakeApi();
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  agentsData.set({ status: 'ready', rows: [], error: '' });
  agentCatalog.set(catalogList());
  selectedAgentId.set('catalog:financial-analyst');
  must(page.api.getCatalogAgent).mockResolvedValue(catalogAgent());
  must(page.api.adoptCatalogAgent).mockResolvedValue(agent({ id: 'n1', catalogId: 'financial-analyst', firstUsedAt: null }));
  unregister = registerAgentAction({ id: 'ask', label: 'Ask', icon: '', order: 10, run: asked });
  asked.mockClear();
  vi.mocked(openAgentPage).mockClear();
  vi.mocked(launchNewSession).mockClear();
});

afterEach(() => {
  unregister();
  cleanup();
  vi.restoreAllMocks();
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
  await flush();
};
/** Opens or closes a <details>, as the browser does it. */
async function toggle(summary: HTMLElement, isOpen = true): Promise<void> {
  const details = must(summary.closest('details'));
  await act(() => {
    details.open = isOpen;
    fireEvent(details, new Event('toggle'));
    return Promise.resolve();
  });
  await flush();
}
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

async function show(): Promise<void> {
  render(<AgentPage />);
  await flush();
}

test('it says what the agent is for, its area, its instructions and where they come from', async () => {
  await show();
  expect(page.api.getCatalogAgent).toHaveBeenCalledWith('financial-analyst');
  expect(document.body).toHaveTextContent('Ready to use');
  expect(document.body).toHaveTextContent('Finance');
  expect(document.body).toHaveTextContent('Reads the accounts');
  expect(document.body).toHaveTextContent('Check the figures twice.');
  expect(screen.getByRole('link', { name: 'example.com/fernwood/agents/financial-analyst.md · MIT' })).toHaveAttribute('target', '_blank');
  expect(document.body).toHaveTextContent('It comes with no skill');
});

test('a skill shows where it is from, and its text and files are read only when opened, once', async () => {
  must(page.api.getCatalogAgent).mockResolvedValue(catalogAgent({ area: 'gardening', source: '', skillDetails: [skill({ source: '', files: [{ path: 'rules.md', size: 12 }] })] }));
  must(page.api.getCatalogSkill).mockResolvedValue({ body: '1. Count twice' });
  must(page.api.getCatalogSkillFile).mockResolvedValue({ text: 'No rounding' });
  await show();
  expect(document.body).toHaveTextContent('gardening');
  expect(document.body).toHaveTextContent('Written for Axiboard');
  expect(page.api.getCatalogSkill).not.toHaveBeenCalled();
  await toggle(screen.getByText('SKILL.md'));
  await toggle(screen.getByText('SKILL.md'), false);
  await toggle(screen.getByText('SKILL.md'));
  expect(page.api.getCatalogSkill).toHaveBeenCalledTimes(1);
  expect(page.api.getCatalogSkill).toHaveBeenCalledWith('ledger-checks');
  expect(screen.getByText('1. Count twice')).toBeInTheDocument();
  expect(page.api.getCatalogSkillFile).not.toHaveBeenCalled();
  await toggle(screen.getByText('rules.md'));
  expect(page.api.getCatalogSkillFile).toHaveBeenCalledWith('ledger-checks', 'rules.md');
  expect(screen.getByText('No rounding')).toBeInTheDocument();
});

test('a skill whose text is refused or cannot be read says why', async () => {
  must(page.api.getCatalogAgent).mockResolvedValue(catalogAgent({ skillDetails: [skill(), skill({ name: 'month-end' })] }));
  must(page.api.getCatalogSkill).mockResolvedValueOnce({ error: 'Not in the catalog' }).mockRejectedValueOnce(new Error('channel closed'));
  await show();
  for (const summary of screen.getAllByText('SKILL.md')) await toggle(summary);
  expect(screen.getByText('Not in the catalog')).toBeInTheDocument();
  expect(screen.getByText('channel closed')).toBeInTheDocument();
});

test('an agent that is refused or cannot be read is told', async () => {
  must(page.api.getCatalogAgent).mockResolvedValue({ error: 'Not in the catalog' });
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('Not in the catalog');
  cleanup();
  must(page.api.getCatalogAgent).mockRejectedValue(new Error('channel closed'));
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('channel closed');
});

test('what was read of the agent picked before is never shown for the next one, however late it comes', async () => {
  const answers = new Map<unknown, (value: unknown) => void>();
  must(page.api.getCatalogAgent).mockImplementation((id) => new Promise((resolve) => answers.set(id, resolve)));
  await show();
  await act(() => {
    selectedAgentId.set('catalog:api-tester');
    return Promise.resolve();
  });
  await act(() => {
    must(answers.get('financial-analyst'))(catalogAgent());
    return Promise.resolve();
  });
  expect(document.body).toHaveTextContent('Loading…');
  expect(document.body).not.toHaveTextContent('Check the figures twice.');
});

test('with no agent of the catalog picked it asks to pick one', async () => {
  selectedAgentId.set('catalog:');
  agentsData.set({ status: 'ready', rows: [], error: '' });
  await show();
  expect(button('Browse the catalog')).toBeInTheDocument();
  await press(button('Browse the catalog'));
  expect(openAgentPage).toHaveBeenCalledWith('catalog:');
  expect(page.api.getCatalogAgent).not.toHaveBeenCalled();
});

test('New session makes the agent the user’s and then starts it', async () => {
  await show();
  await press(button(/New session/));
  expect(page.api.adoptCatalogAgent).toHaveBeenCalledWith('financial-analyst');
  expect(page.api.getAgentProfiles).toHaveBeenCalled();
  expect(launchNewSession).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1' }), expect.objectContaining({ agentProfileId: 'n1' }));
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('Customize makes it the user’s and opens its instructions', async () => {
  await show();
  await press(button('Customize'));
  expect(openAgentPage).toHaveBeenCalledWith('n1', 'instructions');
  expect(launchNewSession).not.toHaveBeenCalled();
});

test('another action of an agent runs on the profile it was made, under the button pressed', async () => {
  await show();
  const ask = button('Ask');
  await press(ask);
  expect(asked).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), ask);
});

test('New session says there is a project to choose when there are several', async () => {
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API')] };
  await show();
  expect(button(/New session/).querySelectorAll('svg')).toHaveLength(2);
  await press(button(/New session/));
  expect(document.querySelector('.ctx-menu')).toHaveTextContent('Tidewater API');
  expect(launchNewSession).not.toHaveBeenCalled();
  closeContextMenu();
});
