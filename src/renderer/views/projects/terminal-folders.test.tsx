// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders a project's terminals open in: the first one, the project's own folder and each attached
// folder, each once, with the hint a menu row shows beside "Terminal".
import { expect, test } from 'vitest';
import { terminalFolders } from './terminal-folders';

test('the first folder, the project folder and each attached folder come once, the project folder with no hint', () => {
  const project = { root: '/demo/shop', folders: [{ path: '/demo/shop' }, { path: '/demo/docs' }, { path: '/demo/api' }, { path: '/demo/docs' }] };
  expect(terminalFolders(project, '/demo/shop/web')).toEqual([
    { path: '/demo/shop/web', hint: 'in shop/web' },
    { path: '/demo/shop', hint: '' },
    { path: '/demo/docs', hint: 'in demo/docs' },
    { path: '/demo/api', hint: 'in demo/api' },
  ]);
});

test('a first folder that is the project folder is not listed twice', () => {
  expect(terminalFolders({ root: '/demo/shop', folders: [{ path: '/demo/docs' }] }, '/demo/shop')).toEqual([
    { path: '/demo/shop', hint: '' },
    { path: '/demo/docs', hint: 'in demo/docs' },
  ]);
});

test('a project with no folders list, or a null one, has its own folder only, and an empty first folder is left out', () => {
  expect(terminalFolders({ root: '/demo/shop' }, '/demo/shop')).toEqual([{ path: '/demo/shop', hint: '' }]);
  expect(terminalFolders({ root: '/demo/shop', folders: null }, '')).toEqual([{ path: '/demo/shop', hint: '' }]);
});
