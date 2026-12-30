// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests view calls outside its folder (page-deps.ts): each seam goes to the module that defines it, with
// what it was given, and gives back what that module answered.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const stand = vi.hoisted(() => ({
  showContextMenu: vi.fn(() => 'menu'),
  fileIconHtml: vi.fn((name: string) => `<i>${name}</i>`),
  openActionsRun: vi.fn(() => 'run'),
  projectGitView: vi.fn(() => 'git view'),
  gitGraphLoadRepositories: vi.fn((_project: unknown, holder: { repositories?: unknown[] }) => {
    holder.repositories = [{ path: '/demo/a' }];
    return Promise.resolve('ignored');
  }),
  gitGraphRepoList: vi.fn(() => [{ path: '/demo/a' }]),
  gitGraphSortRepositories: vi.fn((repos: unknown[]) => [...repos].reverse()),
  gitGraphState: vi.fn((id: string) => ({ repositoryDropdownOrder: 'name', selectedRepo: id })),
  pathBasename: vi.fn((path: string) => path.split('/').pop() ?? ''),
  helpers: { selectedProject: vi.fn(() => ({ id: 'p1' })), projectTab: vi.fn(() => 'tab') },
  openWebPagePanel: vi.fn(() => 'panel'),
  icons: { plus: (size?: number) => `<svg ${size}/>` },
}));

vi.mock('../../ui/icons', () => ({ PICONS: stand.icons }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: stand.showContextMenu }));
vi.mock('../../ui/file-icons', () => ({ fileIconHtml: stand.fileIconHtml }));
vi.mock('../actions/tab/mount', () => ({ openActionsRun: stand.openActionsRun }));
vi.mock('../git-workspace/workspace', () => ({ projectGitView: stand.projectGitView }));
vi.mock('../git-graph/data', () => ({ gitGraphLoadRepositories: stand.gitGraphLoadRepositories, gitGraphRepoList: stand.gitGraphRepoList }));
vi.mock('../git-graph/settings/settings', () => ({ gitGraphSortRepositories: stand.gitGraphSortRepositories }));
vi.mock('../git-graph/state', () => ({ gitGraphState: stand.gitGraphState }));
vi.mock('../projects/helpers', () => ({ pathBasename: stand.pathBasename }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => stand.helpers }));
vi.mock('../web/WebPage', () => ({ openWebPagePanel: stand.openWebPagePanel }));

import { pageDeps, pageHas, setActionsRunOpener } from './page-deps';
import { openActionsRun } from '../actions/tab/mount';
import type { GgRepo } from '../git-graph/types';
import { unchecked } from '../../../../testing/stand-in';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the seams', () => {
  test("the icons are the app's", () => {
    expect(pageDeps.PICONS()).toBe(stand.icons);
  });

  test('the context menu, the file icons, the web panel and the base name', () => {
    expect(pageDeps.showContextMenu([{ label: 'x' }], { x: 1, y: 2 })).toBe('menu');
    expect(stand.showContextMenu).toHaveBeenCalledWith([{ label: 'x' }], { x: 1, y: 2 });
    expect(pageDeps.fileIconHtml('a.ts')).toBe('<i>a.ts</i>');
    expect(pageDeps.openWebPagePanel({ url: 'https://example.com', title: 'Docs' })).toBe('panel');
    expect(stand.openWebPagePanel).toHaveBeenCalledWith({ url: 'https://example.com', title: 'Docs' });
    expect(pageDeps.pathBasename('/demo/shop')).toBe('shop');
  });

  test('the selected project and its tab come from the project helpers, looked up when asked', () => {
    expect(pageDeps.selectedProject()).toEqual({ id: 'p1' });
    expect(pageDeps.projectTab({ id: 'p1' })).toBe('tab');
    expect(stand.helpers.projectTab).toHaveBeenCalledWith({ id: 'p1' });
  });

  test("the Git workspace's view and the Actions run opener", () => {
    expect(pageDeps.projectGitView({ id: 'p1' })).toBe('git view');
    expect(stand.projectGitView).toHaveBeenCalledWith({ id: 'p1' });
    const target = { repoPath: '/demo/a', runId: 7, jobId: null };
    expect(() => pageDeps.openActionsRun({ id: 'p1' }, target)).toThrow(ReferenceError);
    setActionsRunOpener(openActionsRun);
    expect(pageDeps.openActionsRun({ id: 'p1' }, target)).toBe('run');
    expect(stand.openActionsRun).toHaveBeenCalledWith({ id: 'p1' }, target);
  });

  test("the Git Graph's repositories: the list, the loader that fills the holder, the sorter and the state", async () => {
    expect(pageDeps.gitGraphRepoList({ id: 'p1' })).toEqual([{ path: '/demo/a' }]);
    const holder: { repositories?: GgRepo[] } = {};
    await expect(pageDeps.gitGraphLoadRepositories({ id: 'p1' }, holder)).resolves.toBeUndefined();
    expect(holder.repositories).toEqual([{ path: '/demo/a' }]);
    expect(pageDeps.gitGraphSortRepositories(unchecked([1, 2]), 'name')).toEqual([2, 1]);
    expect(stand.gitGraphSortRepositories).toHaveBeenCalledWith([1, 2], 'name');
    expect(pageDeps.gitGraphState('p9')).toEqual({ repositoryDropdownOrder: 'name', selectedRepo: 'p9' });
  });

  test('every part of the page is there', () => {
    expect(pageHas).toEqual({ gitGraph: true, openActionsRun: true, relativeTimes: true, gitDiffLines: true, changeTree: true, fileIcons: true });
  });
});
