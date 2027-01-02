// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads › From your repositories: nothing is read before the tab is looked at, each row says in
// words how it is and what can be done, and the focus is never lost when a row changes or goes.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: vi.fn() }));
vi.mock('../agent-profiles/RepositoryLookDialog', () => ({ openRepositoryLook: vi.fn() }));
vi.mock('../agent-profiles/RepositoryShareDialog', () => ({ openRepositoryShare: vi.fn() }));

import type { SquadsState } from '../../../../shared/src/agent-squads';
import type { RepositoryAgents, RepositoryItem } from '../../../common/ipc/agents-repository-api';
import { fakeApi, type Fake, type FakeApi } from '../../../../testing/agent-page-kit';
import { button, flush, press } from '../../../../testing/agent-tab-kit';
import { stubView } from '../../../../testing/in-view';
import { must } from '../../../../testing/must';
import { repositoryItem, repositoryOf } from '../../../../testing/repository-agents-kit';
import { openAgentPage } from '../agent-profiles/agents-page';
import { agentsData } from '../agent-profiles/agents-view-state';
import { repositoriesData } from '../agent-profiles/repositories-store';
import { openRepositoryLook } from '../agent-profiles/RepositoryLookDialog';
import { openRepositoryShare } from '../agent-profiles/RepositoryShareDialog';
import { squadsData } from '../agent-profiles/squads-store';
import { AgentsRepositoriesSection } from './AgentsRepositoriesSection';

let page: FakeApi;
const alert = vi.fn();
const fake = (name: string): Fake => must(page.api[name]);
/** Runs it and lets what it started finish. */
const later = (run: () => unknown): Promise<void> =>
  act(() => {
    run();
    return Promise.resolve();
  });
const mine = { id: 'a1', name: 'Reviewer', approved: true };
const NO_SQUADS: SquadsState = { squads: [], changedDefaults: 0, leadCli: 'claude' };

beforeEach(() => {
  page = fakeApi();
  repositoriesData.set({ list: null, error: '' });
  agentsData.set({ status: 'ready', rows: [], error: '' });
  squadsData.set({ state: NO_SQUADS, error: '' });
  for (const mock of [openAgentPage, openRepositoryLook, openRepositoryShare]) vi.mocked(mock).mockClear();
  alert.mockClear();
  vi.stubGlobal('alert', alert);
  stubView();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function lists(...repositories: RepositoryAgents[]): void {
  fake('getRepositoryAgents').mockResolvedValue(repositories);
}
const shop = (...items: Partial<RepositoryItem>[]): RepositoryAgents => repositoryOf({ items: items.map((item) => repositoryItem(item)) });
async function open(...repositories: RepositoryAgents[]): Promise<void> {
  lists(...repositories);
  render(<AgentsRepositoriesSection />);
  await flush();
}
/** An agent or a squad changed: the page has its list again. */
const changed = (): Promise<void> => later(() => squadsData.set({ state: NO_SQUADS, error: '' }));
const rows = (): HTMLElement[] => screen.getAllByRole('listitem');
const status = (): HTMLElement => screen.getByRole('status');
const buttonsOf = (row: HTMLElement): (string | null)[] =>
  within(row)
    .queryAllByRole('button')
    .map((one) => one.textContent);

test('nothing is read before the tab is in view; then once, and again at every change of an agent or of a squad', async () => {
  const view = stubView(false);
  await open(shop({}));
  await changed();
  expect(fake('getRepositoryAgents')).not.toHaveBeenCalled();
  expect(status()).toBeEmptyDOMElement();
  await view.look(must(view.watched()[0]));
  expect(fake('getRepositoryAgents')).toHaveBeenCalledOnce();
  await later(() => agentsData.set({ status: 'ready', rows: [], error: '' }));
  await later(() => squadsData.set({ state: null, error: 'No database' }));
  expect(fake('getRepositoryAgents')).toHaveBeenCalledTimes(3);
});

test('while the agents or the squads are not read yet the folders wait for them', async () => {
  agentsData.set({ status: 'loading', rows: [], error: '' });
  await open(shop({}));
  expect(fake('getRepositoryAgents')).not.toHaveBeenCalled();
  expect(status()).toHaveTextContent('Reading the repositories…');
  await later(() => agentsData.set({ status: 'error', rows: [], error: 'No database' }));
  expect(rows()).toHaveLength(1);
});

test('with no folder to show it says what it is for and how to make one', async () => {
  await open(repositoryOf({ items: [] }));
  expect(screen.queryByRole('group')).toBeNull();
  expect(status()).toHaveTextContent('None of your repositories has such a folder. To make one, choose Share in a repository… in the menu of an agent or of a squad.');
});

test('each row says how it is and has what can be done with it', async () => {
  await open(
    shop(
      { id: 'a', name: 'New one' },
      { id: 'b', name: 'Same one', state: 'same', here: mine },
      { id: 'c', name: 'Theirs', state: 'changedThere', here: mine },
      { id: 'd', name: 'Ours', state: 'changedHere', here: mine },
      { id: 'e', name: 'Both', state: 'changedBoth', here: mine },
      { id: 'f', name: 'Namesake', state: 'another', here: { ...mine, approved: false } },
      { id: 'g', name: 'Namesake squad', what: 'squad', state: 'another', here: { ...mine, name: 'Namesake squad' } },
      { id: 'h', name: 'Gone one', state: 'gone', here: mine },
      { id: 'i', name: 'Broken', state: 'unreadable', reason: 'It is a link.' },
    ),
  );
  expect(rows().map((row) => [row.querySelector('.agp-repository-state')?.textContent, ...buttonsOf(row)])).toEqual([
    ['Not here yet', 'Look…'],
    ['Up to date'],
    ['Changed in the repository', 'Look…'],
    ['Changed by you', 'Write…'],
    ['Changed on both sides', 'Look…', 'Write…'],
    ['You have another agent with this name: Reviewer', 'Look…'],
    ['You have another squad with this name', 'Look…'],
    ['No longer in this folder', 'Stop following'],
    ['It cannot be read. It is a link.'],
  ]);
  expect(must(rows()[6])).toHaveTextContent('Squad');
  expect(screen.getByRole('group', { name: 'shop' })).toHaveTextContent('/work/shop, on main');
  expect(status()).toHaveTextContent('9 agents and squads in 1 repository.');
});

test('a repository that cannot be read says why, beside the others', async () => {
  await open(shop({ state: 'same', here: mine }), repositoryOf({ repository: '/work/far', name: 'far', folder: '/work/far', branch: '', items: [], problem: 'This folder does not answer.' }));
  const far = screen.getByRole('group', { name: 'far' });
  expect(far).toHaveTextContent('This folder does not answer.');
  expect(far).not.toHaveTextContent(', on');
  expect(status()).toHaveTextContent('1 agent or squad in 2 repositories.');
});

test('an agent that waits for its approval says so, and its page is one press away', async () => {
  await open(shop({ state: 'same', here: { ...mine, approved: false } }));
  expect(must(rows()[0])).toHaveTextContent('Up to date · Waits for your approval');
  await press(button('Open its page: Reviewer'));
  expect(openAgentPage).toHaveBeenCalledWith('a1', 'overview');
});

test('Look and Write open their dialogs; what was done is said, and the focus stays on the button or goes to its row', async () => {
  await open(shop({ state: 'changedBoth', here: mine }));
  const look = button('Look at Reviewer in shop');
  act(() => {
    look.focus();
  });
  await press(look);
  const [repository, item, { opener, onClosed }] = must(vi.mocked(openRepositoryLook).mock.lastCall);
  expect([repository.name, item.id, opener]).toEqual(['shop', 'reviewer', look]);
  act(() => {
    onClosed('');
  });
  expect(look).toHaveFocus();
  await press(button('Write Reviewer in shop'));
  const [shared, from] = must(vi.mocked(openRepositoryShare).mock.lastCall);
  expect([shared, from.repository?.name]).toEqual([{ what: 'agent', id: 'a1', name: 'Reviewer' }, 'shop']);
  act(() => {
    must(from.onClosed)();
  });
  await press(look);
  act(() => {
    onClosed('Imported 1 squad.');
  });
  expect(status()).toHaveTextContent('Imported 1 squad.');
  lists(shop({ state: 'same', here: mine }));
  await changed();
  expect(look).not.toBeInTheDocument();
  expect(must(rows()[0])).toHaveFocus();
  expect(status()).toHaveTextContent('Imported 1 squad.');
});

test('a row that changed under an open dialog has the focus once the dialog closes', async () => {
  await open(shop({ state: 'changedThere', here: mine }));
  await press(button('Look at Reviewer in shop'));
  const [, , { onClosed }] = must(vi.mocked(openRepositoryLook).mock.lastCall);
  const inDialog = document.body.appendChild(document.createElement('input'));
  inDialog.focus();
  lists(shop({ state: 'same', here: mine }));
  await changed();
  expect(inDialog).toHaveFocus();
  inDialog.remove();
  act(() => {
    onClosed('Imported 1 squad.');
  });
  expect(must(rows()[0])).toHaveFocus();
});

test('Stop following is done at once and said; the focus goes to the list, as the row goes', async () => {
  await open(shop({ state: 'gone', here: mine }));
  const stop = button('Stop following Reviewer in shop');
  act(() => {
    stop.focus();
  });
  fake('stopFollowingRepository').mockResolvedValueOnce({ error: 'No database' });
  await press(stop);
  expect(alert).toHaveBeenCalledWith('No database');
  fake('stopFollowingRepository').mockResolvedValue({ ok: true });
  lists();
  await press(stop);
  expect(fake('stopFollowingRepository')).toHaveBeenLastCalledWith('agent', 'a1');
  expect(status()).toHaveTextContent('Reviewer no longer follows shop. It stays here as it is.');
  expect(button('Read again')).toHaveFocus();
});

test('Read again reads the folders once more, and says it while it does', async () => {
  await open(shop({}));
  let answer: (value: unknown) => void = () => {};
  fake('getRepositoryAgents').mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await press(button('Read again'));
  expect(status()).toHaveTextContent('Reading the repositories…');
  await later(() => answer([shop({}, { id: 'b' })]));
  expect(status()).toHaveTextContent('2 agents and squads in 1 repository.');
});

test('a list that cannot be read is told and keeps what it had; an older answer that comes late says nothing', async () => {
  await open(shop({}));
  fake('getRepositoryAgents').mockResolvedValue({ error: 'No database' });
  await press(button('Read again'));
  expect(screen.getByRole('alert')).toHaveTextContent('The repositories could not be read. No database');
  expect(rows()).toHaveLength(1);
  let late: (value: unknown) => void = () => {};
  fake('getRepositoryAgents').mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  await changed();
  fake('getRepositoryAgents').mockRejectedValue(new Error('Broken'));
  await changed();
  await later(() => late([]));
  expect(screen.getByRole('alert')).toHaveTextContent('Broken');
  expect(rows()).toHaveLength(1);
});
