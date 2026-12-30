// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project folder as a Git repository in the History: its tab is called
// "project" and stays first whatever the order, its name is the one the
// History uses everywhere (Find too), and while it is not a repository the
// History offers git init there (the empty state and the toolbar).
// Run: npx vitest run src/renderer/views/git-graph/project-folder.test.tsx
import { afterEach, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { gitGraphSortRepositories } from './settings/settings';
import { gitGraphRepoName, gitGraphState } from './state';
import { gitGraphFindMatches } from './helpers';
import { GitGraphNoFolders } from './paint';
import { gitGraphDraw } from './root';
import { pageDeps } from './page-deps';
import { gitRepoName } from '../git-changes/changes-model';
import type { GgRepo, GgState } from './types';
import { first, must } from '../../../../testing/must';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const ROOT = '/home/u/Axiboard/shop';
const tick = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

afterEach(() => {
  document.body.replaceChildren();
  delete (window as { api?: unknown }).api;
  vi.restoreAllMocks();
});

test("the project folder's repository stays the first tab whatever the order", () => {
  const repos: GgRepo[] = [{ path: ROOT, project: true, label: 'project' }, { path: '/work/zeta' }, { path: '/work/alpha' }];
  expect(gitGraphSortRepositories(repos, 'attachmentOrder').map((r) => r.path)).toEqual([ROOT, '/work/zeta', '/work/alpha']);
  expect(gitGraphSortRepositories(repos, 'name').map((r) => r.path)).toEqual([ROOT, '/work/alpha', '/work/zeta']);
  expect(gitGraphSortRepositories(repos, 'fullPath').map((r) => r.path)).toEqual([ROOT, '/work/alpha', '/work/zeta']);
  // Without one, the orders are as they were.
  expect(gitGraphSortRepositories(repos.slice(1), 'name').map((r) => r.path)).toEqual(['/work/alpha', '/work/zeta']);
});

test("a repository is called by its label, else by its folder's name", () => {
  expect(gitRepoName({ path: ROOT, label: 'project' })).toBe('project');
  expect(gitRepoName({ path: '/work/alpha' })).toBe('alpha');
  const state = stateWith({ repositories: [{ path: ROOT, label: 'project' }, { path: '/work/alpha' }] });
  expect(gitGraphRepoName(state, ROOT)).toBe('project');
  expect(gitGraphRepoName(state, '/work/alpha')).toBe('alpha');
  expect(gitGraphRepoName(state, '/elsewhere/beta')).toBe('beta');
});

test('Find matches a row by the name the History gives its repository', () => {
  const rows = [
    { hash: 'r0:a1', subject: 'Plan', repoPath: ROOT },
    { hash: 'r1:b2', subject: 'Code', repoPath: '/work/alpha' },
  ];
  const names: Record<string, string> = { [ROOT]: 'project', '/work/alpha': 'alpha' };
  expect(gitGraphFindMatches(rows, 'project', false, (path) => names[path] ?? '')).toEqual([0]);
  // Without names: the folder's.
  expect(gitGraphFindMatches(rows, 'shop', false)).toEqual([0]);
});

/** The empty state drawn as the tab draws it, with a project and a fake window.api. */
function drawEmpty(state: GgState, answer: unknown) {
  const calls: unknown[][] = [];
  Reflect.set(window, 'api', {
    initProjectFolderGit: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(answer);
    },
  });
  vi.spyOn(pageDeps, 'selectedProject').mockReturnValue(null);
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: 'p-folder', root: ROOT };
  const draw = () => gitGraphDraw(body, createElement(GitGraphNoFolders, { state }), { keep: true, ctx: { project, state, body } });
  draw();
  return { body, calls, draw };
}

test('no repository and the project folder not one: the empty state offers git init there', async () => {
  const state = gitGraphState('p-folder');
  state.repositories = [];
  state.projectFolder = { path: ROOT, git: false };
  // What the repository shown before left (its HEAD): not the new one's.
  state.headHash = '802eadcb';
  state.headBranchName = 'main';
  const { body, calls } = drawEmpty(state, { ok: true, path: ROOT });
  const button = body.querySelector<HTMLButtonElement>('#gg-project-git-btn');
  expect(button?.textContent).toBe('Init Git in project folder');
  expect(button?.title).toContain(ROOT);
  must(button, 'git init button').click();
  await tick();
  expect(calls).toEqual([['p-folder']]);
  expect(state.projectFolder).toEqual({ path: ROOT, git: true });
  expect(state.selectedRepo).toBe(ROOT);
  expect(state.selectedRepos).toEqual([ROOT]);
  expect(state.repositories, 'read again').toBeNull();
  expect(state.headHash).toBeNull();
  expect(state.headBranchName).toBeNull();
  expect(state.projectFolderBusy).toBe(false);
});

test('a failed git init is said beside the button, which stays', async () => {
  const state = gitGraphState('p-folder-fails');
  state.repositories = [];
  state.projectFolder = { path: ROOT, git: false };
  const { body, draw } = drawEmpty(state, { ok: false, error: 'permission denied' });
  first(body, '#gg-project-git-btn').click();
  await tick();
  expect(state.projectFolderError).toBe('permission denied');
  expect(state.projectFolder).toEqual({ path: ROOT, git: false });
  draw();
  expect(body.querySelector('.gg-project-git-error')?.textContent).toBe('Git init failed: permission denied');
  expect(body.querySelector('#gg-project-git-btn')).not.toBeNull();
});

test('nothing is offered when the project folder is a repository, or not known', () => {
  for (const projectFolder of [{ path: ROOT, git: true }, null, undefined]) {
    const state = gitGraphState('p-folder-none');
    state.repositories = [];
    state.projectFolder = projectFolder;
    const { body } = drawEmpty(state, { ok: true });
    expect(body.querySelector('#gg-project-git-btn')).toBeNull();
    expect(body.querySelector('.gg-empty-title')?.textContent).toBe('No folders attached');
    document.body.replaceChildren();
  }
});
