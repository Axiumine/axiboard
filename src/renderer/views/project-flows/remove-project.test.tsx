// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question before a project is removed. Its words, its field and its buttons are pinned by project-flows.golden.test.tsx.
import { afterEach, expect, test, vi } from 'vitest';
import { gitGraphOpenDialog } from '../git-graph/dialogs/dialogs';
import { askRemoveProject } from './remove-project';

const showHistoryDialog = vi.hoisted(() => vi.fn());
vi.mock('../activity/HistoryDialog', () => ({ showHistoryDialog }));

afterEach(() => {
  document.body.replaceChildren();
});

test('it says what is deleted; the history can be downloaded before that, and then nothing is removed', async () => {
  const answer = askRemoveProject(gitGraphOpenDialog, { id: 'p1', name: 'Shop' });
  expect(document.body.textContent).toContain('the activity of its agents and the jobs of its software factory');
  document.querySelector<HTMLButtonElement>('#ws-remove-history')?.click();
  expect(showHistoryDialog).toHaveBeenCalledWith('p1');
  expect(document.querySelector('.gg-dialog')).toBeNull();
  await expect(answer).resolves.toBe(false);
});
