// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads: the squads with what can be done with each, the agents with their words and whether
// sessions can call them, the JSON files, an import from a file and from a pasted text, and the way back to the defaults.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: vi.fn() }));
vi.mock('../agent-profiles/RepositoryShareDialog', () => ({ openRepositoryShare: vi.fn() }));

import { agent, agentRow, catalogAgent, catalogList, fakeApi, squadRow, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { closeContextMenu } from '../../ui/context-menu';
import { openAgentPage } from '../agent-profiles/agents-page';
import { agentsData } from '../agent-profiles/agents-view-state';
import { agentCatalog } from '../agent-profiles/catalog-state';
import { openRepositoryShare } from '../agent-profiles/RepositoryShareDialog';
import { squadsData } from '../agent-profiles/squads-store';
import { AgentsSquadsSection } from './AgentsSquadsSection';
import { changedAgents } from './agents-changed';

let page: FakeApi;
let user: ReturnType<typeof userEvent.setup>;
const confirm = vi.fn<(text?: string) => boolean>(() => true);
const alert = vi.fn();
const fake = (name: string) => must(page.api[name]);

const SQUADS = [squadRow(), squadRow({ id: 'changed-squad', name: 'Changed squad', origin: 'changed', problem: 'An agent has its name.' }), squadRow({ id: 'mine', name: 'My squad', origin: 'own' })];
const ROWS = [agentRow({ id: 'a1', name: 'My agent', role: 'Mine', callable: true }), agentRow({ id: 'a2', name: 'Tester of mine', role: 'Tries', catalogId: 'api-tester', callable: false })];
const item = { what: 'squad', id: 'money', name: 'Money', status: 'new', files: [{ path: 'money.md', text: 'The text' }], warnings: ['It names a command'], notes: ['It joins the list'] };
const PREVIEW = { token: 't1', items: [item, { ...item, what: 'agent', id: 'x', name: 'X agent', status: 'replaces', files: [], warnings: [], notes: [] }, { ...item, id: 'same', name: 'Same one', status: 'same' }], wrong: [{ what: 'squad', name: 'Bad', reason: 'It has one member' }] };

beforeEach(() => {
  page = fakeApi();
  for (const name of ['deleteAgentSquad', 'restoreAgentSquad', 'restoreDefaultSquads']) answers(name, { ok: true });
  answers('duplicateAgentSquad', { id: 'copy' });
  answers('getAgentSquads', { squads: SQUADS, changedDefaults: 1, leadCli: 'claude' });
  answers('getAgentCatalog', catalogList());
  answers('getAgentProfiles', ROWS);
  answers('getChangedAgents', ['a2']);
  answers('getAgentsFile', { text: '{"squads":[]}', count: 1 });
  answers('updateAgentProfile', agent());
  answers('adoptCatalogAgent', agent({ id: 'made' }));
  answers('getCatalogAgent', catalogAgent());
  answers('getAgentProfile', agent({ instructions: 'Mine to say.' }));
  answers('restoreDefaultAgent', agent());
  answers('restoreDefaultAgents', { restored: 1 });
  answers('readAgentsFile', PREVIEW);
  answers('pickAgentsFile', PREVIEW);
  answers('importAgentsFile', { agents: 1, squads: 1 });
  answers('exportAgentsFile', { ok: true, count: 12 });
  agentsData.set({ status: 'loading', rows: [], error: '' });
  agentCatalog.set(null);
  squadsData.set({ state: null, error: '' });
  changedAgents.set([]);
  confirm.mockClear().mockReturnValue(true);
  alert.mockClear();
  vi.mocked(openAgentPage).mockClear();
  vi.stubGlobal('confirm', confirm);
  vi.stubGlobal('alert', alert);
});
afterEach(() => {
  closeContextMenu();
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function answers(name: string, value: unknown): void {
  must(page.api[name]).mockResolvedValue(value);
}
const flush = (): Promise<void> => act(async () => {});
async function open(): Promise<void> {
  user = userEvent.setup();
  render(<AgentsSquadsSection />);
  await flush();
}
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
/** An entry of the menu of what is called `name`. */
async function choose(name: string, entry: string): Promise<void> {
  await user.click(button(`More for ${name}`));
  await user.click(screen.getByText(entry));
  await flush();
}
const entries = (): (string | null)[] => [...document.querySelectorAll('.ctx-item')].map((one) => one.textContent);
const squadNames = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-squad-id]')].map((one) => String(one.dataset.squadId));
const agentKeys = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-listed-agent]')].map((one) => String(one.dataset.listedAgent));
const dialog = (): HTMLElement => screen.getByRole('dialog');

test('the squads say whose they are, how they are named and what is wrong; the search narrows them', async () => {
  await open();
  expect(squadNames()).toEqual(['figures-squad', 'changed-squad', 'mine']);
  const changed = must(document.querySelector<HTMLElement>('[data-squad-id="changed-squad"]'));
  expect(changed).toHaveTextContent('Changed squad Changed');
  expect(changed).toHaveTextContent('@changed-squad · 2 members · 2 sessions at most');
  expect(changed).toHaveTextContent('An agent has its name.');
  await user.type(screen.getByRole('searchbox', { name: 'Search squads' }), 'my squad');
  expect(squadNames()).toEqual(['mine']);
  await user.type(screen.getByRole('searchbox', { name: 'Search squads' }), ' nothing');
  expect(screen.getByText('No squad matches your search.')).toBeVisible();
});

test('a squad is made and changed in the editor', async () => {
  await open();
  await user.click(button('Create squad…'));
  expect(dialog()).toHaveTextContent('Create squad');
  await user.click(button('Cancel'));
  await user.click(button('Edit My squad'));
  expect(within(dialog()).getByRole('textbox', { name: 'Name' })).toHaveValue('My squad');
});

test('the menu of a squad duplicates it, copies its JSON, deletes it, and restores one of the app that was changed', async () => {
  await open();
  await choose('Changed squad', 'Duplicate');
  expect(fake('duplicateAgentSquad')).toHaveBeenCalledWith('changed-squad');
  await choose('Changed squad', 'Copy JSON');
  expect(fake('getAgentsFile')).toHaveBeenCalledWith('squads', 'changed-squad');
  expect(await navigator.clipboard.readText()).toBe('{"squads":[]}');
  await choose('Changed squad', 'Restore…');
  expect(fake('restoreAgentSquad')).toHaveBeenCalledWith('changed-squad');
  confirm.mockReturnValue(false);
  await choose('Changed squad', 'Restore…');
  await choose('Changed squad', 'Delete…');
  expect(fake('restoreAgentSquad')).toHaveBeenCalledOnce();
  expect(fake('deleteAgentSquad')).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await choose('My squad', 'Delete…');
  expect(confirm.mock.lastCall?.[0]).toMatch(/^Delete My squad\?\n\nIt cannot be brought back\./);
  expect(fake('deleteAgentSquad')).toHaveBeenCalledWith('mine');
  await user.click(button('More for Figures squad'));
  expect(entries()).toEqual(['Duplicate', 'Copy JSON', 'Delete…']);
});

test('an agent of the user’s and a squad that is not as Axiboard brings it can be shared in a repository', async () => {
  await open();
  await choose('My squad', 'Share in a repository…');
  expect(openRepositoryShare).toHaveBeenLastCalledWith({ what: 'squad', id: 'mine', name: 'My squad' }, { opener: button('More for My squad') });
  await choose('Changed squad', 'Share in a repository…');
  expect(openRepositoryShare).toHaveBeenLastCalledWith({ what: 'squad', id: 'changed-squad', name: 'Changed squad' }, { opener: button('More for Changed squad') });
  await choose('My agent', 'Share in a repository…');
  expect(openRepositoryShare).toHaveBeenLastCalledWith({ what: 'agent', id: 'a1', name: 'My agent' }, { opener: button('More for My agent') });
  await user.click(button('More for Financial Analyst'));
  expect(entries()).not.toContain('Share in a repository…');
});

test('the repositories are between the agents and the files', async () => {
  await open();
  const titles = [...document.querySelectorAll('.settings-section-title')].map((one) => one.textContent);
  expect(titles).toEqual(['Squads', 'Agents', 'From your repositories', 'Files']);
});

test('what is refused is told, and copies nothing', async () => {
  answers('getAgentsFile', { error: 'Gone' });
  answers('getAgentSquads', { error: 'No disk' });
  squadsData.set({ state: { squads: SQUADS, changedDefaults: 0, leadCli: 'claude' }, error: '' });
  await open();
  expect(screen.getByRole('alert')).toHaveTextContent('The squads could not be read. No disk');
  await choose('My squad', 'Copy JSON');
  expect(alert).toHaveBeenCalledWith('Gone');
});

test('the agents are all there, the user’s first, and are found by words, by area and by what was changed', async () => {
  await open();
  expect(agentKeys()).toEqual(['a1', 'a2', 'catalog:financial-analyst']);
  expect(must(document.querySelector('[data-listed-agent="a1"]'))).toHaveTextContent('My agent Yours');
  expect(must(document.querySelector('[data-listed-agent="a2"]'))).toHaveTextContent('Tester of mine Changed');
  const which = screen.getByRole('combobox', { name: 'Which agents' });
  await user.selectOptions(which, 'Changed by you');
  expect(agentKeys()).toEqual(['a2']);
  await user.selectOptions(which, 'Finance');
  expect(agentKeys()).toEqual(['catalog:financial-analyst']);
  await user.type(screen.getByRole('searchbox', { name: 'Search agents' }), 'nothing');
  expect(screen.getByText('No agent matches your search.')).toBeVisible();
});

test('the switch closes an agent to sessions; one of the catalog becomes the user’s first', async () => {
  await open();
  await user.click(screen.getByRole('checkbox', { name: 'Sessions can call it: Tester of mine' }));
  expect(fake('updateAgentProfile')).toHaveBeenLastCalledWith('a2', { callable: true });
  expect(fake('adoptCatalogAgent')).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox', { name: 'Sessions can call it: Financial Analyst' }));
  await flush();
  expect(fake('adoptCatalogAgent')).toHaveBeenCalledWith('financial-analyst');
  expect(fake('updateAgentProfile')).toHaveBeenLastCalledWith('made', { callable: false });
  answers('updateAgentProfile', { error: 'It is gone' });
  await user.click(screen.getByRole('checkbox', { name: 'Sessions can call it: My agent' }));
  await flush();
  expect(alert).toHaveBeenCalledWith('It is gone');
});

test('the name and the description of an agent, saved together', async () => {
  await open();
  await choose('Financial Analyst', 'Name and description…');
  expect(fake('adoptCatalogAgent')).not.toHaveBeenCalled();
  const name = within(dialog()).getByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, 'Accountant');
  await user.type(within(dialog()).getByRole('textbox', { name: 'What it is for' }), ' well');
  answers('updateAgentProfile', { error: 'This name is taken' });
  await user.click(button('Save'));
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('This name is taken');
  answers('updateAgentProfile', agent());
  await user.click(button('Save'));
  expect(fake('updateAgentProfile')).toHaveBeenLastCalledWith('made', { name: 'Accountant', role: 'Reads the accounts well' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the instructions, with the catalog’s to go back to', async () => {
  await open();
  await choose('Tester of mine', 'Instructions…');
  const text = within(dialog()).getByRole('textbox');
  expect(text).toHaveValue('Mine to say.');
  await user.click(button('Reset to default'));
  expect(text).toHaveValue('Check the figures twice.');
  await user.click(button('Save'));
  expect(fake('updateAgentProfile')).toHaveBeenLastCalledWith('a2', { instructions: 'Check the figures twice.' });
  await choose('My agent', 'Instructions…');
  await user.type(within(dialog()).getByRole('textbox'), ' More.');
  answers('updateAgentProfile', { error: 'Too long' });
  await user.click(button('Save'));
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('Too long');
  answers('updateAgentProfile', agent());
  await user.click(button('Save'));
  expect(fake('updateAgentProfile')).toHaveBeenLastCalledWith('a1', { instructions: 'Mine to say. More.' });
  await choose('Financial Analyst', 'Instructions…');
  expect(within(dialog()).getByRole('textbox')).toHaveValue('Check the figures twice.');
  await user.click(button('Cancel'));
  answers('getAgentProfile', null);
  await choose('My agent', 'Instructions…');
  expect(within(dialog()).getByRole('textbox')).toHaveValue('');
  await user.click(button('Cancel'));
  answers('getCatalogAgent', { error: 'Not in the catalog' });
  await choose('Financial Analyst', 'Instructions…');
  expect(alert).toHaveBeenCalledWith('Not in the catalog');
});

test('the rest of an agent is on its page, and one that was changed goes back to the catalog’s', async () => {
  await open();
  await choose('My agent', 'Open its page');
  await choose('Financial Analyst', 'Open its page');
  expect(vi.mocked(openAgentPage).mock.calls).toEqual([['a1'], ['catalog:financial-analyst']]);
  confirm.mockReturnValue(false);
  await choose('Tester of mine', 'Restore…');
  expect(fake('restoreDefaultAgent')).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await choose('Tester of mine', 'Restore…');
  expect(fake('restoreDefaultAgent')).toHaveBeenCalledWith('a2');
});

test('the defaults come back after a yes, those of the squads and those of the agents apart', async () => {
  await open();
  expect(screen.getByText('You changed or deleted 1 squad of Axiboard.')).toBeVisible();
  expect(screen.getByText('You changed 1 agent of the catalog.')).toBeVisible();
  confirm.mockReturnValue(false);
  await user.click(button('Restore the default squads'));
  expect(fake('restoreDefaultSquads')).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(button('Restore the default squads'));
  expect(fake('restoreDefaultSquads')).toHaveBeenCalledOnce();
  answers('restoreDefaultAgents', { error: 'Busy' });
  await user.click(button('Restore the default agents'));
  expect(alert).toHaveBeenCalledWith('Busy');
  answers('restoreDefaultAgents', { restored: 1 });
  answers('getChangedAgents', []);
  await user.click(button('Restore the default agents'));
  await flush();
  expect(fake('restoreDefaultAgents')).toHaveBeenCalledTimes(2);
  expect(button('Restore the default agents')).toBeDisabled();
});

test('agents that main cannot compare are not said to be changed', async () => {
  must(page.api.getChangedAgents).mockRejectedValue(new Error('No'));
  await open();
  expect(screen.getByText('The agents of the catalog are as it brings them.')).toBeVisible();
  const before = fake('getChangedAgents').mock.calls.length;
  answers('getChangedAgents', { error: 'No' });
  answers('getAgentProfiles', [...ROWS]);
  act(() => page.emit('onAgentProfilesChanged', null));
  await flush();
  expect(fake('getChangedAgents').mock.calls.length).toBeGreaterThan(before);
  expect(button('Restore the default agents')).toBeDisabled();
  answers('restoreDefaultSquads', { error: 'Busy' });
  await user.click(button('Restore the default squads'));
  expect(alert).toHaveBeenCalledWith('Busy');
});

test('the export says how many; one that was given up says nothing', async () => {
  await open();
  await user.click(button('Export squads'));
  expect(fake('exportAgentsFile')).toHaveBeenLastCalledWith('squads');
  expect(screen.getByText('Exported 12 squads.')).toBeVisible();
  await user.click(button('Export agents'));
  expect(screen.getByText('Exported 12 agents.')).toBeVisible();
  answers('exportAgentsFile', { canceled: true });
  await user.click(button('Export squads'));
  expect(screen.queryByText('Exported 12 squads.')).toBeNull();
});

test('a pasted JSON is shown before it is imported: what is new, what changes, what is the same and what is wrong', async () => {
  await open();
  await user.click(button('Import squads'));
  expect(button('Read it')).toBeDisabled();
  await user.click(within(dialog()).getByRole('textbox'));
  await user.paste('{"squads":[]}');
  await user.click(button('Read it'));
  expect(fake('readAgentsFile')).toHaveBeenCalledWith('{"squads":[]}');
  expect(dialog()).toHaveTextContent('1 new · 1 replaced · 1 as they are here already · 1 not imported');
  expect(dialog()).toHaveTextContent('Bad: It has one member');
  expect(dialog()).toHaveTextContent('It names a command');
  expect(dialog()).toHaveTextContent('waits for your approval');
  expect(within(dialog()).queryByText('Same one')).toBeNull();
  await user.click(button('Import'));
  expect(fake('importAgentsFile')).toHaveBeenCalledWith('t1');
  expect(screen.getByText('Imported 1 squad and 1 agent.')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a file is chosen, given up, refused, and one with nothing new cannot be imported', async () => {
  await open();
  await user.click(button('Import agents'));
  answers('pickAgentsFile', { canceled: true });
  await user.click(button('Choose a file…'));
  expect(button('Choose a file…')).toBeVisible();
  answers('pickAgentsFile', { error: 'This is not JSON.' });
  await user.click(button('Choose a file…'));
  expect(within(dialog()).getByText('This is not JSON.')).toBeVisible();
  must(page.api.pickAgentsFile).mockRejectedValue(new Error('No disk'));
  await user.click(button('Choose a file…'));
  expect(within(dialog()).getByText('No disk')).toBeVisible();
  answers('pickAgentsFile', { token: 't2', items: [{ ...item, status: 'same' }], wrong: [] });
  await user.click(button('Choose a file…'));
  expect(dialog()).not.toHaveTextContent('waits for your approval');
  await user.click(button('Import'));
  expect(fake('importAgentsFile')).not.toHaveBeenCalled();
  await user.click(button('Choose another'));
  answers('pickAgentsFile', PREVIEW);
  await user.click(button('Choose a file…'));
  answers('importAgentsFile', { error: 'Something changed since you read the file.' });
  await user.click(button('Import'));
  expect(dialog()).toHaveTextContent('Something changed since you read the file.');
});
