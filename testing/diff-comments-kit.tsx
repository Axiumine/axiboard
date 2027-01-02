// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the comments on a diff: the Changes of a repository with one changed file, as the app draws them, and
// a comment that is kept.
import { act, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { renderProjectGitTab } from '../src/renderer/views/git-changes/GitChangesView';
import { refreshRepositories, storeFor } from '../src/renderer/views/git-changes/changes-store';
import type { GitChange } from '../src/renderer/views/git-changes/changes-model';
import { pageDeps } from '../src/renderer/views/git-changes/page-deps';
import { wireGitChanges } from '../src/renderer/app/wire/git-changes';
import { unmountIsland } from '../src/renderer/app/mount';
import type { MenuEntry, MenuItem } from '../src/renderer/ui/context-menu';
import { commentsStore, type KeptComment } from '../src/renderer/views/diff-comments/comments-store';
import { must } from './must';

export const REPO = '/work/shop';
/** Two hunks: the lines 4 to 7 of the text, then 9 to 11. */
export const DIFF = ['diff --git a/f.ts b/f.ts', '--- a/f.ts', '+++ b/f.ts', '@@ -1,3 +1,3 @@', ' one', '-two', '+TWO', ' three', '@@ -10,1 +10,3 @@', ' ten', '+eleven', '+twelve', '\\ No newline at end of file', ''].join('\n');

export const q = (root: ParentNode, selector: string): HTMLElement => must(root.querySelector<HTMLElement>(selector), selector);
export const qa = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
export const settle = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });

export const changed = (more: Partial<GitChange> = {}): GitChange => ({ path: 'f.ts', status: 'modified', indexStatus: ' ', worktreeStatus: 'M', ...more });
export const kept = (id: string, more: Partial<KeptComment> = {}): KeptComment => ({ id, repo: REPO, path: 'f.ts', where: 'unstaged', old: null, new: [2, 2], code: '+TWO', more: 0, before: 'two', after: 'three', text: `text of ${id}`, at: 1, ...more });

/** The diff of every file by side, or of each one. */
type Diffs = Partial<Record<'unstaged' | 'staged', string | Record<string, string>>>;
interface Options {
  diffs?: Diffs;
  changes?: GitChange[];
  change?: Partial<GitChange>;
  truncated?: boolean;
  projectId?: string;
  api?: Record<string, unknown>;
}
export interface Mounted {
  body: HTMLElement;
  projectId: string;
  /** The repository changed, and was read again. */
  change: (diffs: Diffs, changes?: GitChange[]) => Promise<void>;
  /** The page is drawn again, as at every change of a session: the view goes with its focus, and another comes. */
  redraw: () => void;
}

// What a test does in the Changes, and looks for in them.
export const plus = (view: Mounted, index: number): HTMLElement => q(view.body, `.git-dl[data-line="${index}"] .git-dl-add`);
export const field = (view: Mounted): HTMLTextAreaElement => must(view.body.querySelector<HTMLTextAreaElement>('.git-comment textarea'), 'the field');
export const button = (view: Mounted, name: string): HTMLElement =>
  must(
    qa(view.body, 'button').find((one) => one.textContent === name),
    name,
  );
export const list = (view: Mounted): readonly KeptComment[] => commentsStore(view.projectId).list();
/** The line of the diff a comment is drawn under. */
export const above = (view: Mounted): string | undefined => must(q(view.body, '.git-comment').previousElementSibling).getAttribute('data-line') ?? undefined;
export function type(view: Mounted, text: string): void {
  fireEvent.change(field(view), { target: { value: text } });
}
export function write(view: Mounted, index: number, text: string): void {
  fireEvent.click(plus(view, index));
  type(view, text);
  fireEvent.keyDown(field(view), { key: 'Enter', ctrlKey: true });
}

const mounted: HTMLElement[] = [];
const original = { ...pageDeps };
let count = 0;
let menu: readonly MenuEntry[] = [];

function draw(projectId: string): HTMLElement {
  const body = document.createElement('div');
  document.body.appendChild(body);
  mounted.push(body);
  act(() => {
    renderProjectGitTab({ id: projectId }, body);
  });
  return body;
}

export async function mountChanges({ diffs = { unstaged: DIFF }, change = {}, changes = [changed(change)], truncated = false, projectId = `comments-${++count}`, api = {} }: Options = {}): Promise<Mounted> {
  wireGitChanges();
  const now = { diffs, changes };
  const diffOf = (path: string, side: 'unstaged' | 'staged'): string => {
    const diff = now.diffs[side] ?? '';
    return typeof diff === 'string' ? diff : (diff[path] ?? '');
  };
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ path: REPO, git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: now.changes }] }),
      getProjectGitDiff: (_project: string, _repo: string, path: string, side: 'unstaged' | 'staged') => Promise.resolve({ ok: true, diff: diffOf(path, side), truncated, diffId: 'd' }),
      stageProjectGitFiles: () => Promise.resolve({ ok: true }),
      stageProjectGitLines: () => Promise.resolve({ ok: true }),
      ...api,
    },
  });
  pageDeps.showContextMenu = (items) => {
    menu = items;
  };
  const view: Mounted = {
    body: draw(projectId),
    projectId,
    change: async (next, files = now.changes) => {
      Object.assign(now, { diffs: next, changes: files });
      await act(() => refreshRepositories(storeFor({ id: projectId }, view.body), { quiet: true }));
      await settle();
    },
    redraw: () => {
      view.body.remove();
      view.body = draw(projectId);
    },
  };
  await settle();
  return view;
}

/** What a right-click on `target` shows: nothing when the menu is not the view's. */
export function rowMenu(target: Element): MenuItem[] {
  menu = [];
  fireEvent.contextMenu(target);
  return menu.filter((one): one is MenuItem => !!one);
}

export function resetChanges(): void {
  for (const body of mounted.splice(0)) {
    act(() => {
      unmountIsland(body, { sync: true });
    });
    body.remove();
  }
  Object.assign(pageDeps, original);
  vi.restoreAllMocks();
  document.body.replaceChildren();
}
