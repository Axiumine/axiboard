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

test('the boxes start as the answer says, the button follows them, Remove selected removes the ticked ones', async () => {
  const repo = { id: 'r', name: 'shop', mainPath: '/w/shop', worktrees: [] };
  const merged = { ok: true, base: 'main', worktrees: [{ path: '/w/a', branch: 'a', eligible: true }, { path: '/w/b', branch: 'b', eligible: true, fresh: true }] };
  Reflect.set(window, 'api', {
    getMergedWorktrees: async () => merged,
    listWorktreeBranches: async () => ({ ok: true, local: [{ name: 'main' }], remote: [] }),
    removeWorktree: vi.fn(async () => ({ ok: true })),
  });
  const actions = { setNotice: vi.fn(), reload: vi.fn(async () => {}) };
  const d = createWorktreeActionDialogs(actions as never, {
    formDialog: o => wtFormDialog(o as never), previewTemplate: () => '', patternsText: () => '',
  });
  wtTabState('p').repositories = [];
  const done = d.merged({ id: 'p' } as never, repo as never);
  await new Promise(r => setTimeout(r, 20));
  const boxes = [...document.querySelectorAll<HTMLInputElement>('#wt-x-list input[data-merged]')];
  expect(boxes.map(b => b.checked)).toEqual([true, false]);
  const confirm = document.querySelector<HTMLButtonElement>('.add-project-add-btn')!;
  expect(confirm.disabled).toBe(false);
  boxes[0].click(); await new Promise(r => setTimeout(r, 20));
  expect(confirm.disabled).toBe(true);
  boxes[1].click(); await new Promise(r => setTimeout(r, 20));
  expect(confirm.disabled).toBe(false);
  confirm.click(); await new Promise(r => setTimeout(r, 40));
  await done;
  expect((window.api as unknown as { removeWorktree: ReturnType<typeof vi.fn> }).removeWorktree).toHaveBeenCalledTimes(1);
});
