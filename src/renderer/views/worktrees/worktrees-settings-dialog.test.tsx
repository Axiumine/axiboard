// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktree settings dialog over the real WtFormDialog: its preview line is a
// React root on its span, redrawn as the folder template is typed. (Its golden
// against the legacy file is skipped without that file.)
// Run: npx vitest run src/renderer/views/worktrees/worktrees-settings-dialog
import { expect, test } from 'vitest';
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import { wtFormDialog } from './WtFormDialog';
import { wtPreviewTemplate } from './worktrees-create';
import { wtPatternsText } from './worktrees-changes';
import { wtTabState } from './worktrees-actions';
import { must } from '../../../../testing/must';
test('the preview shows the template filled in and follows the typing', async () => {
  const actions = { setNotice: () => {}, reload: async () => {} };
  const d = createWorktreeActionDialogs(actions, {
    formDialog: (o) => wtFormDialog(o),
    previewTemplate: (t, r, ref, root) => wtPreviewTemplate(t, r, ref, root),
    patternsText: (l) => wtPatternsText(l),
  });
  wtTabState('p').repositories = [{ id: 'r', name: 'shop', mainPath: '/w/shop', worktrees: [] }];
  void d.settings({ id: 'p', root: '/w' });
  await new Promise((r) => setTimeout(r, 20));
  const prev = must(document.querySelector('#wt-s-preview'));
  expect(prev.textContent).toBe('/w/shop.worktrees/feature-example');
  const input = must(document.querySelector<HTMLInputElement>('#wt-s-template'));
  input.value = '$BASE_ROOT/x-$REF_NAME';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  expect(prev.textContent).toBe('/w/x-feature-example');
});
