// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { HOME, ROOTS } from '../sample/projects';
import { AUTHOR, changes, commitInfo, demoCommits, diffOf, NEW_TEXT, OLD_TEXT } from '../sample/git';
import type { Answers } from '../types';
import type { DemoWorld } from '../world';

// Git of the demo: each project's folder is a repository with a short history and two files not committed.

const DIRTY: Record<string, [string, string]> = {
  [ROOTS.trail]: ['src/map/MapView.tsx', 'src/map/tileCache.ts'],
  [ROOTS.bakery]: ['src/order.html', 'src/styles.css'],
  [ROOTS.weather]: ['src/forecast.py', 'README.md'],
};

/** The project's folder when it is one of the sample repositories; a project made in the demo has none. */
function pathOf(world: DemoWorld, id: string): string | undefined {
  const path = world.projects.find((p) => p.id === id)?.folders[0]?.path;
  return path && DIRTY[path] ? path : undefined;
}

const changed = (path: string | undefined) => (path ? DIRTY[path] : []);

const fileChange = (path: string) => ({ path, oldPath: null, status: 'modified', insertions: 3, deletions: 2 });

function info(world: DemoWorld, id: string) {
  const path = pathOf(world, id);
  if (!path) return { ok: true, repositories: [] };
  const commits = demoCommits(world.now).map((c) => ({ hash: c.hash, shortHash: c.shortHash, author: c.authorName, date: c.authorDate, subject: c.subject }));
  const repository = { path, mode: 'in-place', git: true, branch: 'main', detached: false, head: commits[0].hash, dirty: true, ahead: 1, behind: 0, operation: null, changes: changes(...DIRTY[path]), stats: { insertions: 9, deletions: 2 }, commits };
  return { ok: true, repositories: [repository], projectFolder: { path, git: false } };
}

function graph(world: DemoWorld) {
  const commits = demoCommits(world.now);
  return { ok: true, hasMore: false, commits, stashes: [], uncommitted: { changeCount: 2 }, refs: { heads: [{ name: 'main', hash: commits[0].hash, isHead: true, upstream: 'origin/main' }] } };
}

function commit(world: DemoWorld, [id, , hash]: any[]) {
  const commits = demoCommits(world.now);
  const found = commits.find((c) => c.hash === hash) ?? commits[0];
  return { ok: true, commit: commitInfo(found), files: changed(pathOf(world, id)).map(fileChange) };
}

const worktree = (world: DemoWorld, path: string) => {
  const [head] = demoCommits(world.now);
  return {
    path,
    head: head.hash,
    branch: 'main',
    detached: false,
    bare: false,
    locked: false,
    lockReason: '',
    prunable: false,
    prunableReason: '',
    isMain: true,
    exists: true,
    kind: 'main',
    attached: true,
    attachedMode: 'in-place',
    attachedPath: null,
    dirty: true,
    ahead: 1,
    behind: 0,
    lastCommit: { hash: head.hash, time: Date.parse(head.authorDate), subject: head.subject },
    created: null,
  };
};

function worktrees(world: DemoWorld, id: string) {
  const path = pathOf(world, id);
  const repository = path ? { id: path, commonDir: `${path}/.git`, name: path.split('/').at(-1), mainPath: path, bare: false, nested: false, attachedFolders: [path], worktrees: [worktree(world, path)] } : null;
  const settings = { pathTemplate: '', copyPatterns: [], copyIgnores: [], postCreateCmd: '', preRemoveCmd: '', startAfterCreate: 'none', sortOrder: 'default', collapsedGroups: [] };
  return { ok: true, repositories: repository ? [repository] : [], settings, homeDir: HOME };
}

export const GIT: Answers = {
  'get-project-vcs': ({ world }, [id]) => ({ ok: true, git: !!pathOf(world, id), hg: false }),
  'get-project-git-info': ({ world }, [id]) => info(world, id),
  'get-project-git-status': ({ world }, [id]) => ({ byPath: { [pathOf(world, id) ?? '']: { git: true, branch: 'main', dirty: true } } }),
  'get-folder-git-status': () => ({ git: true, branch: 'main' }),
  'get-project-forges': ({ world }, [id]) => ({ ok: true, repositories: [{ path: pathOf(world, id) ?? '', github: false, gitlab: false, otherHosts: [] }], isAsking: false }),
  'get-project-git-graph': ({ world }) => graph(world),
  'get-git-graph-commit-detail': ({ world }, params) => commit(world, params),
  'get-git-graph-compare-detail': ({ world }, [id]) => ({ ok: true, files: changed(pathOf(world, id)).map(fileChange) }),
  'get-git-graph-file-diff-between': () => ({ oldContent: OLD_TEXT, newContent: NEW_TEXT }),
  'get-git-graph-global-preferences': () => ({ preferences: {} }),
  'get-git-graph-remotes': () => ({ remotes: [{ name: 'origin' }] }),
  'get-project-git-diff': (_, [, , path]) => ({ ok: true, diff: diffOf(path), truncated: false }),
  'get-project-worktrees': ({ world }, [id]) => worktrees(world, id),
  'get-file-timeline': ({ world }) => ({ ok: true, repoRoot: ROOTS.trail, entries: demoCommits(world.now).map((c) => ({ hash: c.hash, shortHash: c.shortHash, subject: c.subject, author: AUTHOR.name, date: c.authorDate })) }),
};
