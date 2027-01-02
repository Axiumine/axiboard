// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Look…, at an agent or a squad of a repository: its texts beside those that are here, the choice to replace one that is
// here already, and the import of what was shown and of nothing else.
import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn() }));
vi.mock('../../editor/MergeView', () => ({
  MergeView: ({ original, modified, collapse = true }: { original: string; modified: string; collapse?: boolean }) => (
    <pre data-testid="compared" data-folds={collapse}>
      {`${original} => ${modified}`}
    </pre>
  ),
}));

import type { RepositoryItem } from '../../../common/ipc/agents-repository-api';
import { fakeApi, type Fake, type FakeApi } from '../../../../testing/agent-page-kit';
import { button, flush, press } from '../../../../testing/agent-tab-kit';
import { must } from '../../../../testing/must';
import { lookItem, lookOf, repositoryItem, repositoryOf } from '../../../../testing/repository-agents-kit';
import { openAgentPage } from './agents-page';
import { openRepositoryLook } from './RepositoryLookDialog';
import { repositoriesData } from './repositories-store';

let page: FakeApi;
const closed = vi.fn<(said: string) => void>();
const fake = (name: string): Fake => must(page.api[name]);
/** Runs it and lets what it started finish. */
const later = (run: () => unknown): Promise<void> =>
  act(() => {
    run();
    return Promise.resolve();
  });
const SHOP = 'example.com/fernwood/shop';

beforeEach(() => {
  page = fakeApi();
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf());
  fake('importRepositoryItem').mockResolvedValue({ agents: 1, squads: 0, id: 'made' });
  fake('getRepositoryAgents').mockResolvedValue([repositoryOf()]);
  closed.mockClear();
  vi.mocked(openAgentPage).mockClear();
});
afterEach(async () => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) await press(cancel);
  repositoriesData.set({ list: null, error: '' });
  document.body.innerHTML = '';
});

async function open(item: Partial<RepositoryItem> = {}, over: Parameters<typeof repositoryOf>[0] = {}): Promise<HTMLElement> {
  const opener = document.body.appendChild(document.createElement('button'));
  openRepositoryLook(repositoryOf(over), repositoryItem(item), { opener, onClosed: closed });
  await flush();
  return screen.getByRole('dialog');
}
const importButton = (): HTMLElement => button('Import');
const replaceMine = (): HTMLElement => screen.getByRole('checkbox', { name: /Replace mine/ });

test('it says where the texts are, that the name of a repository vouches for nobody, and what an approval is for', async () => {
  const dialog = await open();
  expect(fake('lookAtRepositoryItem')).toHaveBeenCalledWith(SHOP, 'agent', 'reviewer', false);
  expect(dialog).toHaveTextContent('Reviewer, from shop');
  expect(dialog).toHaveTextContent('/work/shop, on main');
  expect(dialog).toHaveTextContent('The name of a repository does not say who wrote these texts');
  expect(dialog).toHaveTextContent('Once approved, it works in all your projects, not only in this repository.');
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('where the texts are is what the look has read: the branch may not be that of the list any more', async () => {
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf({ folder: '/work/shop-two', branch: 'other-work' }));
  const dialog = await open();
  expect(dialog).toHaveTextContent('/work/shop-two, on other-work');
  expect(dialog).not.toHaveTextContent('on main');
});

test('nothing is imported while it is read, and the button says so', async () => {
  let answer: (value: unknown) => void = () => {};
  fake('lookAtRepositoryItem').mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const dialog = await open({}, { branch: '' });
  expect(within(dialog).getByRole('status')).toHaveTextContent('Reading…');
  expect(importButton()).toHaveAttribute('aria-disabled', 'true');
  await press(importButton());
  expect(fake('importRepositoryItem')).not.toHaveBeenCalled();
  await later(() => answer(lookOf({ branch: '' })));
  expect(within(dialog).getByRole('status')).toHaveTextContent('1 new');
  expect(dialog).toHaveTextContent('/work/shop');
  expect(dialog).not.toHaveTextContent(', on');
  expect(importButton()).not.toHaveAttribute('aria-disabled');
});

test('a changed text is compared with the one that is here, a new one and one that is the same open when asked', async () => {
  const files = [
    { path: 'INSTRUCTIONS.md', text: 'Twice.' },
    { path: 'agent.json', text: '{}' },
    { path: 'skills/ship/SKILL.md', text: 'Ship it.' },
  ];
  const before = [
    { path: 'INSTRUCTIONS.md', text: 'Once.' },
    { path: 'agent.json', text: '{}' },
    { path: 'skills/ship/old.sh', text: 'echo' },
  ];
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf({ items: [lookItem({ status: 'replaces', files, before, warnings: ['It names a command'], notes: ['Its limits stay'] })] }));
  const dialog = await open({ state: 'changedThere' });
  const names = [...dialog.querySelectorAll('summary')].map((one) => one.textContent);
  expect(names).toEqual(['INSTRUCTIONS.md changed', 'agent.json the same', 'skills/ship/SKILL.md new']);
  expect(screen.getByRole('group', { name: 'What changes in INSTRUCTIONS.md' })).toHaveTextContent('Once. => Twice.');
  expect(dialog).not.toHaveTextContent('Ship it.');
  const last = must([...dialog.querySelectorAll('details')].at(-1));
  await act(async () => {
    last.open = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(last).toHaveTextContent('Ship it.');
  // No line is folded: a fold opens with the mouse alone.
  expect(screen.getByTestId('compared')).toHaveAttribute('data-folds', 'false');
  expect(dialog).toHaveTextContent('skills/ship/old.sh');
  expect(dialog).toHaveTextContent('It names a command');
  expect(dialog).toHaveTextContent('Its limits stay');
  expect(dialog).toHaveTextContent('Agent · replaces the one here');
  expect(within(dialog).getByRole('status')).toHaveTextContent('1 changed');
});

test('an agent that has the name of another comes in beside it, unless the user asks to replace theirs, which reads it again', async () => {
  const dialog = await open({ state: 'another', here: { id: 'mine', name: 'My reviewer', approved: true } });
  expect(replaceMine()).not.toBeChecked();
  expect(dialog).toHaveTextContent('it comes in as a new agent, and My reviewer stays as it is');
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf({ token: 'look-2' }));
  await press(replaceMine());
  expect(fake('lookAtRepositoryItem')).toHaveBeenLastCalledWith(SHOP, 'agent', 'reviewer', true);
  await press(importButton());
  expect(fake('importRepositoryItem')).toHaveBeenCalledWith('look-2');
});

test('an imported agent opens its page, where Approve is, and the list is read again', async () => {
  await open();
  await press(importButton());
  expect(fake('importRepositoryItem')).toHaveBeenCalledWith('look-1');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(openAgentPage).toHaveBeenCalledWith('made', 'overview');
  expect(closed).toHaveBeenCalledExactlyOnceWith('Imported 1 agent.');
  expect(repositoriesData.get().list).toHaveLength(1);
});

test('a squad says what it brings, and its import stays in the list', async () => {
  const items = [lookItem({ what: 'squad', id: 'pair', name: 'Pair' }), lookItem(), lookItem({ id: 'reader', name: 'Reader', status: 'same', files: [] })];
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf({ items }));
  fake('importRepositoryItem').mockResolvedValue({ agents: 1, squads: 1, id: 'pair' });
  const dialog = await open({ what: 'squad', id: 'pair', name: 'Pair', state: 'another', here: { id: 'pair', name: 'Pair', approved: true } });
  expect(dialog).toHaveTextContent('it comes in as a new squad');
  expect(dialog).toHaveTextContent('A squad works in all your projects as soon as it is imported');
  expect(dialog).toHaveTextContent('Agent · as it is here already');
  expect(within(dialog).getByRole('status')).toHaveTextContent('2 new · 1 the same');
  await press(importButton());
  expect(fake('getAgentSquads')).toHaveBeenCalled();
  expect(openAgentPage).not.toHaveBeenCalled();
  expect(closed).toHaveBeenCalledWith('Imported 1 squad and 1 agent.');
});

test('a refused import is told, and what would be brought is read again before the next one', async () => {
  const dialog = await open();
  fake('importRepositoryItem').mockResolvedValueOnce({ error: 'Something changed here since this was shown.' });
  fake('lookAtRepositoryItem').mockResolvedValue(lookOf({ token: 'look-2' }));
  await press(importButton());
  expect(screen.getByRole('alert')).toHaveTextContent('Something changed here since this was shown.');
  expect(dialog).toBeInTheDocument();
  await press(importButton());
  expect(fake('importRepositoryItem').mock.calls).toEqual([['look-1'], ['look-2']]);
});

test('what cannot be read is told and cannot be imported; a call that fails says why', async () => {
  fake('lookAtRepositoryItem').mockResolvedValue({ error: 'It is not in the folder of this repository any more.' });
  const dialog = await open();
  expect(within(dialog).getByText('It is not in the folder of this repository any more.')).toHaveAttribute('role', 'alert');
  expect(importButton()).toHaveAttribute('aria-disabled', 'true');
  await press(button('Cancel'));
  expect(closed).toHaveBeenCalledExactlyOnceWith('');
  expect(document.querySelector('body > button')).toHaveFocus();
  fake('lookAtRepositoryItem').mockRejectedValue(new Error('No answer'));
  expect(await open()).toHaveTextContent('No answer');
});
