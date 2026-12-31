// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Remove merged" dialog over the real WtFormDialog: its list of boxes is a
// React root (WtMergedList) the dialog redraws, and the confirm button follows
// the boxes. (Its golden against the legacy file is skipped without that file.)
// Run: npx vitest run src/renderer/views/worktrees/worktrees-merged-dialog
import { expect, test, vi } from 'vitest';
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import { wtFormDialog } from './WtFormDialog';
import { wtTabState } from './worktrees-actions';
import { must } from '../../../../testing/must';

test('the boxes start as the answer says, the button follows them, Remove selected removes the ticked ones', async () => {
  const repo = { id: 'r', name: 'shop', mainPath: '/w/shop', worktrees: [] };
  const merged = {
    ok: true,
    base: 'main',
    worktrees: [
      { path: '/w/a', branch: 'a', eligible: true },
      { path: '/w/b', branch: 'b', eligible: true, fresh: true },
    ],
  };
  const removeWorktree = vi.fn(() => Promise.resolve({ ok: true }));
  Reflect.set(window, 'api', {
    getMergedWorktrees: () => Promise.resolve(merged),
    listWorktreeBranches: () => Promise.resolve({ ok: true, local: [{ name: 'main' }], remote: [] }),
    removeWorktree,
  });
  const actions = { setNotice: vi.fn(), reload: vi.fn(async () => {}) };
  const d = createWorktreeActionDialogs(actions, {
    formDialog: (o) => wtFormDialog(o),
    previewTemplate: () => '',
    patternsText: () => '',
  });
  wtTabState('p').repositories = [];
  const done = d.merged({ id: 'p' }, repo);
  await new Promise((r) => setTimeout(r, 20));
  const boxes = [...document.querySelectorAll<HTMLInputElement>('#wt-x-list input[data-merged]')];
  expect(boxes.map((b) => b.checked)).toEqual([true, false]);
  const confirm = must(document.querySelector<HTMLButtonElement>('.add-project-add-btn'));
  expect(confirm.disabled).toBe(false);
  must(boxes[0]).click();
  await new Promise((r) => setTimeout(r, 20));
  expect(confirm.disabled).toBe(true);
  must(boxes[1]).click();
  await new Promise((r) => setTimeout(r, 20));
  expect(confirm.disabled).toBe(false);
  confirm.click();
  await new Promise((r) => setTimeout(r, 40));
  await done;
  expect(removeWorktree).toHaveBeenCalledTimes(1);
});

test('a squashed branch goes with what the list said of it, so that it is checked again', async () => {
  const removeWorktree = vi.fn(() => Promise.resolve({ ok: true }));
  Reflect.set(window, 'api', {
    getMergedWorktrees: () =>
      Promise.resolve({
        ok: true,
        base: 'main',
        worktrees: [
          { path: '/w/a', branch: 'a', eligible: true, mergedBy: 'content', head: 'abc' },
          { path: '/w/b', branch: 'b', eligible: true },
        ],
      }),
    listWorktreeBranches: () => Promise.resolve({ ok: true, local: [{ name: 'main' }], remote: [] }),
    removeWorktree,
  });
  const d = createWorktreeActionDialogs(
    { setNotice: vi.fn(), reload: vi.fn(() => Promise.resolve()) },
    {
      formDialog: (o) => wtFormDialog(o),
      previewTemplate: () => '',
      patternsText: () => '',
    },
  );
  wtTabState('p').repositories = [];
  const done = d.merged({ id: 'p' }, { id: 'r', name: 'shop', mainPath: '/w/shop', worktrees: [] });
  await vi.waitFor(() => expect(document.querySelectorAll('#wt-x-list input[data-merged]')).toHaveLength(2));
  must(document.querySelector<HTMLButtonElement>('.add-project-add-btn')).click();
  await done;
  expect(removeWorktree.mock.calls).toEqual([
    ['p', '/w/a', { deleteBranch: true, merged: { base: 'main', head: 'abc' } }],
    ['p', '/w/b', { deleteBranch: true }],
  ]);
});
