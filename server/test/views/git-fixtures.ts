// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up repositories, histories and worktrees for the tests of the Git and Worktrees views, and a way to open one.
import type { Change, GraphCommit, GraphData, Repository, Worktree, WorktreeListing, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import { afterEach } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { ALL_VIEWS } from '../../src/views/index';
import type { ViewTarget } from '../../src/ui/contract';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import { renderView, type Rendered, type RenderOptions } from '../support/render-view';

function statusOf(code: string): Change['status'] {
  if (code === '??') return 'untracked';
  return code === 'UU' ? 'conflicted' : 'modified';
}

export function change(path: string, code: string, extra: Partial<Change> = {}): Change {
  const [index, worktree] = [code[0] ?? ' ', code[1] ?? ' '];
  const status = statusOf(code);
  return { path, status, code, indexStatus: index, worktreeStatus: worktree, staged: index !== ' ' && index !== '?', ...extra };
}

export function repository(extra: Partial<Repository> = {}): Repository {
  return {
    path: '/work/app',
    mode: 'in-place',
    git: true,
    branch: 'main',
    ahead: 1,
    behind: 2,
    changes: [change('src/a.ts', 'M '), change('src/b.ts', ' M'), change('new.txt', '??')],
    stats: { insertions: 3, deletions: 1 },
    commits: [{ hash: 'a'.repeat(40), shortHash: 'aaaaaaa', author: 'Ann', date: '2026-12-01T10:00:00Z', subject: 'first commit' }],
    ...extra,
  };
}

export const DIFF = 'diff --git a/src/b.ts b/src/b.ts\n--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n';

export function commit(name: string, parents: string[], extra: Partial<GraphCommit> = {}): GraphCommit {
  const hash = name.padEnd(40, '0');
  return { hash, shortHash: hash.slice(0, 7), parents: parents.map((parent) => parent.padEnd(40, '0')), authorName: 'Ann', authorEmail: 'ann@example.com', authorDate: '2026-12-01T10:00:00Z', commitDate: '2026-12-01T10:00:00Z', subject: `commit ${name}`, ...extra };
}

export function graphData(extra: Partial<GraphData> = {}): GraphData {
  return {
    ok: true,
    hasMore: false,
    commits: [commit('merge', ['main', 'feat'], { isHead: true, refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } }), commit('feat', ['root'], { refs: { heads: ['feat'], remotes: [], tags: [] } }), commit('main', ['root']), commit('root', [])],
    stashes: [{ hash: 'stash'.padEnd(40, '0'), index: 0, message: 'wip', date: '2026-12-01T11:00:00Z', baseCommitHash: 'main'.padEnd(40, '0') }],
    uncommitted: { changeCount: 3 },
    refs: { heads: [{ name: 'main', hash: 'merge'.padEnd(40, '0'), isHead: true, upstream: 'origin/main' }] },
    ...extra,
  };
}

export function worktree(path: string, branch: string, extra: Partial<Worktree> = {}): Worktree {
  return {
    path,
    head: 'abcdef1234567890',
    branch,
    detached: false,
    bare: false,
    locked: false,
    lockReason: '',
    prunable: false,
    prunableReason: '',
    isMain: false,
    exists: true,
    kind: 'classic',
    attached: false,
    attachedMode: null,
    attachedPath: null,
    dirty: false,
    ahead: 0,
    behind: 0,
    lastCommit: null,
    created: null,
    ...extra,
  };
}

export function worktreeRepo(worktrees: Worktree[], extra: Partial<WorktreeRepository> = {}): WorktreeRepository {
  return { id: '/work/app/.git', commonDir: '/work/app/.git', name: 'app', mainPath: '/work/app', bare: false, nested: false, worktrees, ...extra };
}

export const MAIN = worktree('/work/app', 'main', { isMain: true, kind: 'main', attached: true });
export const FEAT = worktree('/work/app.worktrees/feat', 'feat', { dirty: true, ahead: 2 });

export function listing(repositories: WorktreeRepository[] = [worktreeRepo([MAIN, FEAT])], settings: Partial<WorktreeListing['settings']> = {}): WorktreeListing {
  return {
    ok: true,
    homeDir: '/work',
    settings: { pathTemplate: '$BASE_PATH.worktrees/$REF_NAME', copyPatterns: [], copyIgnores: [], postCreateCmd: '', preRemoveCmd: '', startAfterCreate: 'none', sortOrder: 'default', collapsedGroups: [], ...settings },
    repositories,
  };
}

export interface Opened extends Rendered {
  readonly link: FakeLink;
  /** The screen, once what was asked has had time to answer. */
  readonly see: () => Promise<string>;
}

let projects = 0;

/** A test that fails never reaches its destroy, and a renderer left open keeps the file's process alive. */
const live = new Set<() => Promise<void>>();

afterEach(async () => {
  for (const destroy of [...live]) await destroy();
});

/** Opens a view on a project of its own: what a view remembers of one does not reach the next test. */
export async function open(viewId: string, answers: Answers, options: RenderOptions & FakeLinkOptions & { target?: ViewTarget } = {}): Promise<Opened> {
  const definition = ALL_VIEWS.find((view) => view.id === viewId);
  if (!definition) throw new Error(`No view ${viewId}`);
  const { target, missing, computer, ...render } = options;
  const link = createFakeLink(answers, { ...(missing ? { missing } : {}), ...(computer ? { computer } : {}) });
  const screen = await renderView(definition, target ?? { projectId: `p${++projects}` }, link, { width: 120, height: 36, ...render });
  const see = async (): Promise<string> => {
    await screen.run(() => sleep(30));
    return screen.frame();
  };
  const destroy = async (): Promise<void> => {
    if (live.delete(destroy)) await screen.destroy();
  };
  live.add(destroy);
  await see();
  return { ...screen, link, see, destroy };
}

/** A shifted letter goes as the key with shift: the harness sends its capital, which a kitty keyboard names 'shift+P'. */
async function press(view: Opened, name: string): Promise<void> {
  const letter = /^shift\+([a-z])$/.exec(name)?.[1];
  if (letter === undefined) await view.press(name);
  else await view.run(() => view.setup.mockInput.pressKey(letter, { shift: true }));
}

/** Presses keys one after the other, then shows the screen. */
export async function keys(view: Opened, ...names: string[]): Promise<string> {
  for (const name of names) {
    await press(view, name);
    await view.see();
  }
  return view.see();
}
