// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Share in a repository…: which one, what would be written in it and what stops that, and the files written only as they
// were shown. What is done with git after that is the user's.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../editor/MergeView', () => ({
  MergeView: ({ original, modified }: { original: string; modified: string }) => <pre>{`${original} => ${modified}`}</pre>,
}));

import type { RepositoryAgents } from '../../../common/ipc/agents-repository-api';
import { fakeApi, type Fake, type FakeApi } from '../../../../testing/agent-page-kit';
import { button, flush, press } from '../../../../testing/agent-tab-kit';
import { must } from '../../../../testing/must';
import { repositoryItem, repositoryOf, writeOf } from '../../../../testing/repository-agents-kit';
import { repositoriesData } from './repositories-store';
import { openRepositoryShare } from './RepositoryShareDialog';

let page: FakeApi;
const closed = vi.fn();
const fake = (name: string): Fake => must(page.api[name]);
/** Runs it and lets what it started finish. */
const later = (run: () => unknown): Promise<void> =>
  act(() => {
    run();
    return Promise.resolve();
  });
const AGENT = { what: 'agent', id: 'a1', name: 'Reviewer' } as const;
const SHOP = repositoryOf({ items: [] });
const SITE = repositoryOf({ repository: '/work/site', name: 'site', folder: '/work/site', branch: '', items: [], projectIds: [] });
const TEAM = '.axiboard-team/agents/reviewer';

beforeEach(() => {
  page = fakeApi();
  lists([SHOP]);
  fake('previewRepositoryWrite').mockImplementation((repository) => Promise.resolve(writeOf(repository === SITE.repository ? { folder: SITE.folder, branch: '' } : {})));
  fake('writeRepositoryFiles').mockResolvedValue({ ok: true, folder: '/work/shop', files: 2, projectId: 'p2' });
  fake('openGitChangesWindow').mockResolvedValue(true);
  closed.mockClear();
});
afterEach(async () => {
  const close = screen.queryByRole('button', { name: /^(Cancel|Close)$/ });
  if (close) await press(close);
  repositoriesData.set({ list: null, error: '' });
  document.body.innerHTML = '';
});

function lists(repositories: RepositoryAgents[]): void {
  fake('getRepositoryAgents').mockResolvedValue(repositories);
}
let opener: HTMLElement;
async function open(repository?: RepositoryAgents): Promise<HTMLElement> {
  opener = document.body.appendChild(document.createElement('button'));
  openRepositoryShare(AGENT, { opener, onClosed: closed, ...(repository && { repository }) });
  await flush();
  return screen.getByRole('dialog');
}
const status = (): HTMLElement => within(screen.getByRole('dialog')).getByRole('status');
const write = (): HTMLElement => button('Write');
async function pick(repository: string): Promise<void> {
  await later(() => fireEvent.change(screen.getByRole('combobox', { name: 'Repository' }), { target: { value: repository } }));
}

test('with one repository it is shown at once: where it writes, who can read it, and that git is left to the user', async () => {
  const dialog = await open();
  expect(screen.getByRole('combobox', { name: 'Repository' })).toHaveValue(SHOP.repository);
  expect(screen.getByRole('combobox')).toHaveFocus();
  expect(fake('previewRepositoryWrite')).toHaveBeenCalledWith(SHOP.repository, 'agent', 'a1');
  expect(dialog).toHaveTextContent('Share Reviewer in a repository');
  expect(dialog).toHaveTextContent('shop: /work/shop, on main');
  expect(dialog).toHaveTextContent('Whoever can see this repository can read these texts.');
  expect(dialog).toHaveTextContent('Nothing is staged, committed or pushed');
  expect(status()).toHaveTextContent('1 new');
  expect(write()).not.toHaveAttribute('aria-disabled');
});

test('with more than one nothing is read before the user picks, unless one has it already', async () => {
  lists([SHOP, SITE]);
  const dialog = await open();
  expect(fake('previewRepositoryWrite')).not.toHaveBeenCalled();
  expect(write()).toHaveAttribute('aria-disabled', 'true');
  await press(write());
  expect(fake('writeRepositoryFiles')).not.toHaveBeenCalled();
  await pick('/work/site');
  expect(fake('previewRepositoryWrite')).toHaveBeenCalledWith('/work/site', 'agent', 'a1');
  expect(dialog).toHaveTextContent('site: /work/site');
  await press(button('Cancel'));
  const here = { id: 'a1', name: 'Reviewer', approved: true };
  lists([SITE, { ...SHOP, items: [repositoryItem({ id: 'other', here: { ...here, id: 'x' } }), repositoryItem({ state: 'another', here }), repositoryItem({ what: 'squad', here })] }, { ...SHOP, repository: 'third', items: [repositoryItem({ state: 'changedHere', here })] }]);
  await open();
  expect(screen.getByRole('combobox', { name: 'Repository' })).toHaveValue('third');
});

test('from the list the repository is the one of the row', async () => {
  const dialog = await open(SITE);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(button('Cancel')).toHaveFocus();
  expect(fake('getRepositoryAgents')).not.toHaveBeenCalled();
  expect(fake('previewRepositoryWrite')).toHaveBeenCalledWith('/work/site', 'agent', 'a1');
  expect(dialog).toHaveTextContent('site: /work/site');
});

test('what is new, what changes, what goes, and what to look at are shown', async () => {
  const files = [
    { path: `${TEAM}/INSTRUCTIONS.md`, text: 'Twice.', before: 'Once.' },
    { path: `${TEAM}/agent.json`, text: '{}', before: null },
  ];
  fake('previewRepositoryWrite').mockResolvedValue(writeOf({ files, removed: [`${TEAM}/skills/old/SKILL.md`], warnings: [{ file: 'agent.json', what: 'an email address', count: 1 }], notes: ['It follows another repository'] }));
  const dialog = await open();
  expect(status()).toHaveTextContent('1 new · 1 changed · 1 removed');
  expect(dialog).toHaveTextContent('Once. => Twice.');
  expect(dialog).toHaveTextContent(`${TEAM}/skills/old/SKILL.md`);
  expect(dialog).toHaveTextContent('agent.json: an email address (1)');
  expect(dialog).toHaveTextContent('It follows another repository');
});

test('what stops it is listed with its file, and nothing can be written', async () => {
  fake('previewRepositoryWrite').mockResolvedValue(writeOf({ token: null, stops: [{ file: `${TEAM}/INSTRUCTIONS.md`, what: 'a token', count: 2 }] }));
  const dialog = await open();
  expect(status()).toHaveTextContent('Nothing can be written: take out what is listed here first.');
  expect(dialog).toHaveTextContent(`${TEAM}/INSTRUCTIONS.md: a token (2)`);
  expect(write()).toHaveAttribute('aria-disabled', 'true');
  await press(write());
  expect(fake('writeRepositoryFiles')).not.toHaveBeenCalled();
});

test('once written it says what changed, and the changes of the repository are one press away', async () => {
  const dialog = await open();
  await press(write());
  expect(fake('writeRepositoryFiles')).toHaveBeenCalledWith('write-1');
  expect(status()).toHaveTextContent('2 files changed in /work/shop. Nothing was staged or committed: review the changes and commit them yourself.');
  expect(dialog).not.toHaveTextContent('Read it twice.');
  expect(button('Open Changes')).toHaveFocus();
  expect(repositoriesData.get().list).toHaveLength(1);
  await press(button('Open Changes'));
  expect(fake('openGitChangesWindow')).toHaveBeenCalledWith('p2', '/work/shop');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(closed).toHaveBeenCalledOnce();
});

test('from a menu the focus goes back to the button of the menu, and there is nobody else to tell', async () => {
  await open();
  await press(button('Cancel'));
  expect(opener).toHaveFocus();
  closed.mockClear();
  openRepositoryShare(AGENT, { opener });
  await flush();
  await press(button('Cancel'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(closed).not.toHaveBeenCalled();
});

test('where it writes is what the preview has read: the branch may not be that of the list any more', async () => {
  fake('previewRepositoryWrite').mockResolvedValue(writeOf({ folder: '/work/shop-two', branch: 'other-work' }));
  const dialog = await open();
  expect(dialog).toHaveTextContent('shop: /work/shop-two, on other-work');
  expect(dialog).not.toHaveTextContent('main');
});

test('when no project has the very folder there are no changes to open: the window would show another repository', async () => {
  fake('writeRepositoryFiles').mockResolvedValue({ ok: true, folder: '/work/shop', files: 2, projectId: null });
  await open();
  await press(write());
  expect(status()).toHaveTextContent('2 files changed in /work/shop.');
  expect(screen.queryByRole('button', { name: 'Open Changes' })).toBeNull();
  expect(button('Close')).toHaveFocus();
});

test('a repository that has it already, and a folder outside git, have no changes to open', async () => {
  fake('previewRepositoryWrite').mockResolvedValueOnce(writeOf({ files: [] }));
  fake('writeRepositoryFiles').mockResolvedValue({ ok: true, folder: '/work/shop', files: 0, projectId: 'p1' });
  await open();
  expect(status()).toHaveTextContent('The repository has it already, as it is here. No file changes.');
  await press(write());
  expect(status()).toHaveTextContent('No file changed. From now on it follows the file of this repository.');
  expect(screen.queryByRole('button', { name: 'Open Changes' })).toBeNull();
  await press(button('Close'));
  expect(screen.queryByRole('dialog')).toBeNull();
  fake('writeRepositoryFiles').mockResolvedValue({ ok: true, folder: '/work/site', files: 1, projectId: 'p1' });
  await open(SITE);
  await press(write());
  expect(status()).toHaveTextContent('1 file changed in /work/site.');
  expect(screen.queryByRole('button', { name: 'Open Changes' })).toBeNull();
});

test('a refused write is told and what would change is shown again, as it is then', async () => {
  await open();
  fake('writeRepositoryFiles').mockResolvedValueOnce({ error: 'Something changed here or in the repository since this was shown.' });
  fake('previewRepositoryWrite').mockResolvedValue(writeOf({ token: 'write-2' }));
  await press(write());
  expect(screen.getByRole('alert')).toHaveTextContent('Something changed here or in the repository since this was shown.');
  expect(fake('previewRepositoryWrite')).toHaveBeenCalledTimes(2);
  await press(write());
  expect(fake('writeRepositoryFiles').mock.calls).toEqual([['write-1'], ['write-2']]);
});

test('no repository, a list or a preview that fails, and a folder that does not answer are told', async () => {
  lists([]);
  expect(await open()).toHaveTextContent('None of your projects has a folder to write in. Add a project first.');
  await press(button('Cancel'));
  fake('getRepositoryAgents').mockResolvedValue({ error: 'No database' });
  await open();
  expect(screen.getByText('No database')).toHaveAttribute('role', 'alert');
  await press(button('Cancel'));
  const calls = fake('previewRepositoryWrite').mock.calls.length;
  await open({ ...SHOP, problem: 'This folder does not answer.' });
  expect(screen.getByText('This folder does not answer.')).toHaveAttribute('role', 'alert');
  expect(fake('previewRepositoryWrite')).toHaveBeenCalledTimes(calls);
  await press(button('Cancel'));
  fake('previewRepositoryWrite').mockResolvedValue({ error: 'There is no such agent.' });
  await open(SHOP);
  expect(screen.getByText('There is no such agent.')).toHaveAttribute('role', 'alert');
  expect(write()).toHaveAttribute('aria-disabled', 'true');
});
