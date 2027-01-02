// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor of a squad: its words, its members from the agents of the catalog, those of the user and the other squads,
// their parts and their order, and what main says of it.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { agentRow, catalogList, fakeApi, squadMember, squadRow, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { agentsData } from './agents-view-state';
import { agentCatalog } from './catalog-state';
import { openSquadEditor } from './SquadEditor';
import { squadsData } from './squads-store';

let page: FakeApi;

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentCatalog).mockResolvedValue(catalogList());
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow({ id: 'a1', slug: 'mine', name: 'My agent', callable: true })]);
  must(page.api.getAgentSquads).mockResolvedValue({ squads: [squadRow(), squadRow({ id: 'other', name: 'Other squad' })], changedDefaults: 0, leadCli: 'claude' });
  must(page.api.saveAgentSquad).mockResolvedValue({ id: 'new-squad' });
  agentsData.set({ status: 'loading', rows: [], error: '' });
  agentCatalog.set(null);
  squadsData.set({ state: null, error: '' });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

async function open(squad: Parameters<typeof openSquadEditor>[0]): Promise<ReturnType<typeof userEvent.setup>> {
  render(<div />);
  await act(() => {
    openSquadEditor(squad);
    return Promise.resolve();
  });
  return userEvent.setup();
}
const field = (name: RegExp | string): HTMLElement => screen.getByRole('textbox', { name });
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const members = (): (string | null)[] =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => must(item.querySelector('.ws-card-strong')).textContent);
const saved = (): unknown[] => must(must(page.api.saveAgentSquad).mock.lastCall);

test('a new squad of an agent of the user’s, one of the catalog and a squad', async () => {
  const user = await open(null);
  expect(screen.getByRole('dialog')).toHaveTextContent('Create squad');
  await user.type(field('Name'), 'Money team');
  await user.type(field(/What it is for/), 'Looks at money');
  const add = screen.getByRole('combobox', { name: 'Add a member…' });
  expect([...add.querySelectorAll('optgroup')].map((group) => group.label)).toEqual(['Squads', 'Made by you', 'Finance', 'Engineering']);
  for (const name of ['My agent', 'Financial Analyst', 'Other squad']) await user.selectOptions(add, name);
  expect(within(add).queryByRole('option', { name: 'My agent' })).toBeNull();
  await user.type(field('Its part in the squad: My agent'), 'Leads');
  await user.type(field(/How they work together/), 'In turn.');
  await user.click(button('Save'));
  expect(saved()).toEqual([
    null,
    {
      name: 'Money team',
      purpose: 'Looks at money',
      how: 'In turn.',
      members: [
        { agent: 'a1', part: 'Leads' },
        { agent: 'financial-analyst', part: '' },
        { squad: 'other', part: '' },
      ],
    },
  ]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the members of a squad change place and leave, and one that cannot work says why', async () => {
  const user = await open(squadRow({ members: [squadMember('financial-analyst', 'Financial Analyst'), squadMember('api-tester', 'API Tester', { problem: 'It is archived.' })] }));
  expect(screen.getByText('It is archived.')).toBeVisible();
  expect(button('Move Financial Analyst up')).toBeDisabled();
  expect(button('Move API Tester down')).toBeDisabled();
  await user.click(button('Move API Tester up'));
  expect(members()).toEqual(['API Tester', 'Financial Analyst']);
  await user.click(button('Move API Tester down'));
  await user.click(button('Remove API Tester'));
  expect(members()).toEqual(['Financial Analyst']);
  await user.selectOptions(screen.getByRole('combobox'), '');
  expect(members()).toHaveLength(1);
});

test('six members are all there can be, and what main refuses stays on screen with the reason', async () => {
  must(page.api.saveAgentSquad).mockResolvedValue({ error: 'A squad has from 2 to 6 members' });
  const user = await open(squadRow({ members: Array.from({ length: 6 }, (_, index) => squadMember(`m${index}`, `Member ${index}`)) }));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByText('A squad has 6 members at most.')).toBeVisible();
  await user.click(button('Save'));
  expect(saved()[0]).toBe('figures-squad');
  expect(screen.getByRole('alert')).toHaveTextContent('A squad has from 2 to 6 members');
  await user.click(button('Cancel'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
