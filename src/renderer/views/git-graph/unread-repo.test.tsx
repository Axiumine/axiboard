// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History with a repository the desktop could not read (an entry of getProjectGitInfo with `error`): it stays among
// the tabs, and with none chosen what is loaded is of one that was read.
// Run: npx vitest run src/renderer/views/git-graph/unread-repo.test.tsx
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('./paint', async (original) => ({ ...(await original<object>()), gitGraphPaint: vi.fn() }));
vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: vi.fn() }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: vi.fn() }));

import { gitGraphLoadGraph, renderProjectGitGraphTab } from './data';
import { pageDeps } from './page-deps';
import { gitGraphState } from './state';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const UNREAD = { path: '/work/drive', git: true, error: 'git did not answer within 15 s' };
const SOUND = { path: '/work/shop', git: true };
const original = { ...pageDeps };
const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

/** The api of a History over `repositories`; answers the folders whose graph was asked for. */
function setApi(repositories: object[]): unknown[] {
  const asked: unknown[] = [];
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories }),
      getProjectGitGraph: (_id: string, path: string) => {
        asked.push(path);
        return Promise.resolve({ ok: false });
      },
    },
  });
  Object.assign(pageDeps, { gitRepoSelectionOf: (state: { selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: [state.selectedRepo] }) });
  return asked;
}

async function loadedGraph(id: string, selectedRepo: string | null): Promise<unknown> {
  const asked = setApi([]);
  const state = gitGraphState(id);
  Object.assign(state, { repositories: [UNREAD, SOUND], selectedRepo });
  await gitGraphLoadGraph({ id }, state, document.createElement('div'));
  return asked[0];
}

/** The folders a first opening of the tab reads the preferences and the graph of. */
async function openedOn(id: string, repositories: { path: string }[]): Promise<unknown[]> {
  const asked = setApi(repositories);
  const preferences: unknown[] = [];
  Object.assign(pageDeps, {
    selectedProject: () => ({ id }),
    projectTab: () => 'git',
    projectGitView: () => 'history',
    gitGraphSortRepositories: (list: unknown) => list,
    gitGraphLoadInitialPreferences: (_p: unknown, _s: unknown, repo: { path: string }) => {
      preferences.push(repo.path);
      return Promise.resolve();
    },
  });
  renderProjectGitGraphTab({ id }, document.body.appendChild(document.createElement('div')));
  await flush();
  return [preferences[0], asked[0]];
}

test('with none chosen, the graph is of a repository that was read; a chosen one is kept', async () => {
  expect(await loadedGraph('unread-a', null)).toBe(SOUND.path);
  expect(await loadedGraph('unread-b', UNREAD.path)).toBe(UNREAD.path);
});

test('the tab opens on a repository that was read, else on the first', async () => {
  expect(await openedOn('unread-c', [UNREAD, SOUND])).toEqual([SOUND.path, SOUND.path]);
  expect(await openedOn('unread-d', [UNREAD])).toEqual([UNREAD.path, UNREAD.path]);
});
