// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The uncommitted files of the worktree panel are a folder tree, always: folders before files, a
// lone chain of folders in one row, and a folder that closes and opens with its files' diffs.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act } from 'react';
import { wtChangesDialog } from './worktrees-changes-dialog';
import type { Worktree, WorktreeRepo } from './worktrees-list';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const wt: Worktree = { path: '/work/shop.worktrees/feat', branch: 'feat', exists: true };
const repo: WorktreeRepo = { id: '/work/shop/.git', name: 'shop', mainPath: '/work/shop', worktrees: [wt] };
const CHANGES = [
  { path: 'README.md', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' },
  { path: 'src/app/cart/total.ts', status: 'modified', indexStatus: 'M', worktreeStatus: ' ' },
  { path: 'src/app/cart/line.ts', status: 'untracked', indexStatus: '?', worktreeStatus: '?' },
  { path: 'src/app/main.ts', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' },
];
let asked: string[] = [];
let closed: Promise<unknown>;

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const click = async (selector: string) => {
  document.querySelector<HTMLElement>(selector)?.click();
  await settle();
};
/** The rows as they read: depth, then the name; a folder with its count. */
const rows = () =>
  [...document.querySelectorAll<HTMLElement>('.wt-ch-list .wt-ch-folder, .wt-ch-list .wt-ch-file')].map((row) => {
    const name = row.querySelector('.git-folder-name, .wt-ch-name')?.textContent;
    const count = row.querySelector('.git-folder-count')?.textContent;
    const counted = count ? ` (${count})` : '';
    return `${row.style.getPropertyValue('--depth')} ${name}${counted}`;
  });

beforeEach(async () => {
  asked = [];
  Reflect.set(window, 'api', {
    getWorktreeChanges: () => Promise.resolve({ ok: true, branch: 'feat', head: 'abc1234', changes: CHANGES, unpushed: { kind: 'none', total: 0 } }),
    getWorktreeFileDiff: (_project: string, _path: string, file: string) => {
      asked.push(file);
      return Promise.resolve({ ok: true, diff: `+diff of ${file}` });
    },
  });
  closed = wtChangesDialog({ id: 'p1' }, repo, wt, { tabState: () => ({ dialogOpen: false }), reload: vi.fn(), homeDir: () => '/home/demo' });
  await settle();
});
afterEach(async () => {
  await click('[data-act="close"]');
  await closed;
  Reflect.deleteProperty(window, 'api');
});

test('the files are under their folders, folders first', () => {
  expect(rows()).toEqual(['0 src/app (3)', '1 cart (2)', '2 line.ts', '2 total.ts', '1 main.ts', '0 README.md']);
});

test('a folder closes and opens again, and a diff open in it stays open', async () => {
  await click('.wt-ch-file[data-file="1"]');
  expect(asked).toEqual(['src/app/cart/total.ts']);
  await click('.wt-ch-folder[data-folder="src/app/cart"]');
  expect(rows()).toEqual(['0 src/app (3)', '1 cart (2)', '1 main.ts', '0 README.md']);
  expect(document.querySelector('[data-folder="src/app/cart"]')?.getAttribute('aria-expanded')).toBe('false');
  await click('.wt-ch-folder[data-folder="src/app/cart"]');
  expect(rows()).toHaveLength(6);
  expect(document.querySelector('[data-diff="1"]')?.textContent).toContain('diff of src/app/cart/total.ts');
  expect(asked).toHaveLength(1);
});

test('Read again keeps the closed folders closed', async () => {
  await click('.wt-ch-folder[data-folder="src/app"]');
  await click('[data-act="reload"]');
  expect(rows()).toEqual(['0 src/app (3)', '0 README.md']);
});
