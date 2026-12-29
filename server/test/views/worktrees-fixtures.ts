// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer answers the Worktrees view in its tests.
import type { Answers } from '../support/fake-link';
import { change, FEAT, listing, MAIN, open, worktree, worktreeRepo, type Opened } from './git-fixtures';

export const LOCKED = worktree('/work/app.worktrees/held', 'held', { locked: true, lockReason: 'usb' });
export const GONE = worktree('/work/app.worktrees/gone', 'gone', { exists: false, prunable: true, kind: 'claude' });
export const ATTACHED = worktree('/work/app.worktrees/in', 'in', { attached: true, attachedPath: '/links/in' });

export const BRANCHES = {
  local: [
    { name: 'main', head: 'a', upstream: '' },
    { name: 'dev', head: 'b', upstream: '' },
  ],
  remote: [{ name: 'origin/feat/x', remote: 'origin', head: 'c' }],
  checkedOut: { main: '/work/app' },
  defaultBranch: 'main',
  mainBranch: 'main',
};

export const repositories = [worktreeRepo([MAIN, FEAT, LOCKED, GONE, ATTACHED])];

const READS: Answers = {
  'worktree-changes': {
    ok: true,
    path: FEAT.path,
    isMain: false,
    branch: 'feat',
    detached: false,
    head: 'a',
    locked: false,
    operation: null,
    ahead: 2,
    behind: 1,
    changes: [change('x.ts', ' M'), change('y.ts', 'M ')],
    changesTotal: 2,
    stats: { insertions: 2, deletions: 0 },
    lastCommit: null,
    unpushed: { kind: 'upstream', base: 'origin/feat', total: 1, truncated: false, commits: [{ hash: 'h', shortHash: 'h1', author: 'Ann', time: 0, subject: 'wip', files: 1, insertions: 1, deletions: 0 }] },
  },
  'worktree-file-diff': { ok: true, path: 'x.ts', diff: '--- a/x.ts\n+++ b/x.ts\n@@ -1 +1,2 @@\n a\n+added line\n', truncated: false },
  'worktree-merged': {
    ok: true,
    base: 'main',
    worktrees: [
      { path: FEAT.path, branch: 'feat', exists: true, dirty: false, locked: false, eligible: true, reason: '', fresh: false },
      { path: LOCKED.path, branch: 'held', exists: true, dirty: false, locked: true, eligible: false, reason: 'Locked', fresh: false },
    ],
  },
};

export const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-worktrees': listing(repositories),
  'get-projects': [{ folder: 'app', projectPath: '/work/app', sessions: [{ sessionId: 's1', projectPath: FEAT.path, name: 'Fix it' }] }],
  'get-session-states': [{ sessionId: 's1', busy: true }],
  'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }],
  'get-effective-settings': { model: 'x', unknown: 1 },
  'launch-session': { ok: true, sessionId: 's2' },
  'worktree-attach': { ok: true },
  'worktree-detach': { ok: true },
  'worktree-lock': { ok: true },
  'worktree-unlock': { ok: true },
  'worktree-move': { ok: true, path: '/work/elsewhere' },
  'worktree-repair': { ok: true, output: 'repaired' },
  'worktree-prune-preview': { ok: true, worktrees: [{ path: GONE.path, branch: 'gone', reason: 'gitdir gone' }], staleFolders: [{ path: GONE.path, branch: 'gone' }] },
  'worktree-prune': { ok: true, pruned: 1, detached: 1 },
  'worktree-remove': { ok: true, branchDeleted: true, branch: 'feat' },
  'worktree-delete-branch': { ok: true },
  'set-worktree-settings': { ok: true },
  'set-worktree-agent-hook': { ok: true },
  'list-worktree-branches': BRANCHES,
  'list-env-files': { files: ['.env', 'local.json'], defaults: ['.env'] },
  'suggest-worktree-path': { ok: true, path: '/work/app.worktrees/made' },
  'worktree-create': { ok: true, worktree: { path: '/work/app.worktrees/made', branch: 'made', mainPath: '/work/app' }, attached: false, copied: ['.env'], warnings: [], postCreateCmd: 'npm ci' },
  'worktree-run-post-create': { ok: true, output: 'installed' },
  ...READS,
  ...extra,
});

export const view = (extra: Answers = {}, options = {}): Promise<Opened> => open('worktrees.list', answers(extra), { height: 44, ...options });

/** Rows: 0 the repository, 1 main, 2 feat, 3 held, 4 gone, 5 in. */
export async function at(opened: Opened, row: number): Promise<void> {
  await opened.press('home', ...Array.from({ length: row }, () => 'down'));
  await opened.see();
}

export const sent = (opened: Opened, method: Parameters<Opened['link']['callsOf']>[0]): unknown[] => [...(opened.link.callsOf(method).at(-1) ?? [])].slice(1);
