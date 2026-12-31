// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import { createPreview } from '../create-preview';
import type { NewFolder } from '../new-project';

const folder = (path: string, mode: NewFolder['mode'], more: Partial<NewFolder> = {}): NewFolder => ({ path, mode, branch: '', git: null, envFiles: [], copyEnv: [], note: '', ...more });

it('names the project folder, each worktree on its branch and the folders used as they are', () => {
  const folders = [folder('/w/core', 'worktree', { copyEnv: ['.env'] }), folder('/x/Core', 'worktree', { branch: 'fix' }), folder('/w/docs', 'in-place'), folder('/w/ask', null, { git: { git: true } as never })];
  expect(createPreview('Fernwood Shop!', folders, true, '')).toEqual({
    folder: 'fernwood-shop',
    worktrees: [
      { path: '/w/core', dir: 'core', branch: 'fernwood-shop', env: ['.env'] },
      { path: '/x/Core', dir: 'Core-2', branch: 'fernwood-shop', env: [] },
    ],
    inPlace: ['/w/docs'],
  });
  expect(createPreview('Quill', folders, false, 'ignored').worktrees.map((tree) => tree.branch)).toEqual(['quill', 'fix']);
});
