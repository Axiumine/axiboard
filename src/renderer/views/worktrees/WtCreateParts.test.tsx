// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// CreateDialogBody (React) draws what createDialogHtml (its markup twin, which
// the goldens compare with the legacy file) writes: the same DOM, the same
// ticked and chosen controls.
// Run: npx vitest run src/renderer/views/worktrees/WtCreateParts
/// <reference types="node" />
import { expect, test } from 'vitest';
import { mountIsland } from '../../app/mount';
import { CreateDialogBody } from './WtCreateParts';
import { createDialogHtml } from './worktrees-create';
import type { WorktreeRepo } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import { setInnerHtml } from '../../../../testing/test-dom';

const norm = (n: Node) => golden.normalizeHtml(n, { inner: true });

const repo = (name: string, mainPath: string): WorktreeRepo => ({ id: `${mainPath}/.git`, name, mainPath, worktrees: [] });
const shop = repo('shop', '/home/demo/shop');
const api = repo('api <v2>', '/home/demo/api.git');

test('the React body is the string body', () => {
  const settingsList = [{}, { copyPatterns: ['.env*', 'a<b>'], postCreateCmd: 'npm ci && "x"', startAfterCreate: 'codex' }, { startAfterCreate: 'none', copyPatterns: [] }];
  for (const repos of [[shop], [shop, api]]) {
    for (const current of repos) {
      for (const settings of settingsList) {
        const expected = document.createElement('div');
        setInnerHtml(expected, createDialogHtml(repos, current, settings, '/home/demo'));
        const actual = document.createElement('div');
        document.body.appendChild(actual);
        mountIsland(actual, <CreateDialogBody repos={repos} current={current} settings={settings} homeDir="/home/demo" />, { sync: true });
        expect(norm(actual)).toBe(norm(expected));
        const state = (root: Element) => [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].map((el) => (el instanceof HTMLInputElement ? el.checked : el.value));
        expect(state(actual)).toEqual(state(expected));
        actual.remove();
      }
    }
  }
});
