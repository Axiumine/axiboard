// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New worktree dialog over the real WtFormDialog: the body is React, the
// branch selects and the local files fill in once read, Create worktree makes it.
// (Its golden against the legacy file drives the controls on a markup twin.)
// Run: npx vitest run src/renderer/views/worktrees/worktrees-create-dialog
import { expect, test, vi } from 'vitest';
import { wtCreateDialog } from './worktrees-create-dialog';
import type { WtCreateHost } from './worktrees-create-dialog';
import { must } from '../../../../testing/must';

const tick = () => new Promise((resolve) => setTimeout(resolve, 250));

test('opens, fills the lists, creates', async () => {
  const created = { ok: true, worktree: { path: '/w/shop.worktrees/feat', branch: 'feat' }, copied: ['.env'] };
  const createWorktree = vi.fn(() => Promise.resolve(created));
  Reflect.set(window, 'api', {
    listWorktreeBranches: () => Promise.resolve({ ok: true, mainBranch: 'main', local: [{ name: 'main' }, { name: 'dev' }], remote: [{ name: 'origin/x', remote: 'origin' }], checkedOut: { main: '/w/shop' } }),
    listEnvFiles: () => Promise.resolve({ files: ['.env', '.env.local'], defaults: ['.env'] }),
    suggestWorktreePath: () => Promise.resolve({ ok: true, path: '/w/shop.worktrees/feat' }),
    createWorktree,
  });
  const repo = { id: 'r', name: 'shop', mainPath: '/w/shop', attachedFolders: ['/w/shop'], worktrees: [] };
  const state = { repositories: [repo], settings: { startAfterCreate: 'none' }, dialogOpen: false, selectedRepos: ['/w/shop'] };
  const host: WtCreateHost = {
    tabState: () => state,
    setNotice: () => {},
    reload: async () => {},
    sessionsByWorktree: () => new Map(),
    startSession: async () => {},
  };
  const done = wtCreateDialog({ id: 'p' }, null, host, '/w');
  await tick();
  expect([...document.querySelectorAll('#wt-c-start option')].map((o) => o.textContent)).toEqual(['HEAD of the main worktree (main)', 'main', 'dev', 'origin/x']);
  expect([...document.querySelectorAll<HTMLOptionElement>('#wt-c-existing option')].map((o) => [o.value, o.disabled])).toEqual([
    ['main', true],
    ['dev', false],
  ]);
  expect(document.querySelector<HTMLSelectElement>('#wt-c-existing')?.value).toBe('dev');
  expect([...document.querySelectorAll<HTMLInputElement>('#wt-c-env input')].map((i) => i.checked)).toEqual([true, false]);
  const branch = must(document.querySelector<HTMLInputElement>('#wt-c-branch'));
  expect(document.activeElement).toBe(branch);
  branch.value = 'feat';
  must(document.querySelector<HTMLButtonElement>('.add-project-add-btn')).click();
  await tick();
  expect(await done).toEqual(created);
  expect(createWorktree).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.add-project-overlay')).toBeNull();
});
