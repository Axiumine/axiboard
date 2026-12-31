// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list as a whole: the folders with their worktrees, or the flat list, and the keys the tree is kept by.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarFolder } from '../types';
import { fakeEnv, folderData, sessionData } from './sessions-fixtures.scenarios';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));

import { flatModel, projectsModel, WORKTREE_PATTERN } from './model';
import type { FolderData } from './model';
import { unchecked } from '../../../../../testing/stand-in';

const WT = '/work/demo/.claude/worktrees/feat';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  fakeEnv.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The first folder of a grouped model. */
function firstFolder(folders: SidebarFolder[], resort = true): FolderData {
  const folder = projectsModel(folders, resort).folders?.at(0);
  if (!folder) throw new Error('no folder in the model');
  return folder;
}

test('a worktree folder is <repo>/.claude/worktrees/<name>', () => {
  expect(WORKTREE_PATTERN.exec('/repo/.claude/worktrees/feat/')?.slice(1)).toEqual(['/repo', 'feat']);
  expect(WORKTREE_PATTERN.exec('/repo/other')).toBeNull();
});

describe('projectsModel', () => {
  test('no folders, nothing to draw', () => {
    const model = projectsModel([], true);
    expect(model.folders).toEqual([]);
    expect(model.flat).toBeNull();
    expect(model.sortedOrder).toEqual([]);
    expect(model.shown).toEqual([]);
    expect([...model.ids]).toEqual([]);
    expect([...model.keys]).toEqual([]);
  });

  test('a folder with its list, its header and the keys of what it shows', () => {
    fakeEnv.schedulesForFolder.mockReturnValue(['schedule']);
    fakeEnv.decorateScheduleButton.mockImplementation((button) => {
      button.title = 'decorated';
    });
    const group = [sessionData('g1', { slug: 'g' }), sessionData('g2', { slug: 'g' })];
    const model = projectsModel([folderData('/work/demo', [sessionData('a'), ...group])], true);
    const folder = model.folders?.at(0);
    expect(folder).toMatchObject({
      id: 'project-_work_demo',
      title: '/work/demo',
      shortName: 'work/demo',
      inProject: false,
      branchMark: false,
      taskButtonHtml: null,
      collapsed: false,
      worktrees: [],
    });
    expect(folder?.scheduleButtonHtml).toContain('class="project-schedule-btn"');
    expect(folder?.scheduleButtonHtml).toContain('title="decorated"');
    expect(fakeEnv.schedulesForFolder).toHaveBeenCalledWith('/work/demo');
    expect(fakeEnv.decorateScheduleButton.mock.calls.at(0)?.[1]).toEqual(['schedule']);
    expect(folder?.list).toMatchObject({ id: 'sessions-project-_work_demo', folderKey: 'project-_work_demo', kind: 'folder', older: [], olderCount: 0, olderRows: [] });
    expect(folder?.list.visible.map((item) => item.id)).toEqual(['si-a', 'slug-g']);
    expect(model.sortedOrder).toEqual([{ projectPath: '/work/demo', itemIds: ['si-a', 'slug-g'] }]);
    expect(model.shown.map((s) => s.sessionId)).toEqual(['a', 'g1', 'g2']);
    expect([...model.ids].sort((a, b) => a.localeCompare(b))).toEqual(['si-a', 'si-g1', 'si-g2', 'slug-g']);
    expect([...model.keys].sort((a, b) => a.localeCompare(b))).toEqual(['older-project-_work_demo', 'ph-project-_work_demo', 'slug-g']);
  });

  test('the older sessions are counted without the archived ones, a group of them by its sessions', () => {
    fakeEnv.visibleSessionCount = 1;
    const old = (id: string, extra = {}) => sessionData(id, { modified: '2026-06-01T10:00:00.000Z', ...extra });
    const folder = firstFolder([folderData('/work/demo', [sessionData('new'), old('o1'), old('o2', { archived: 1 }), old('o3', { slug: 's' }), old('o4', { slug: 's' })])]);
    expect(folder.list.visible.map((item) => item.id)).toEqual(['si-new']);
    expect(folder.list.older.map((item) => item.id)).toHaveLength(3);
    expect(folder.list.olderRows.map((row) => row.sessionId).sort((a, b) => a.localeCompare(b))).toEqual(['o1', 'o2', 'o3', 'o4']);
    expect(folder.list.olderCount).toBe(3);
  });

  test('a folder inside a project reads as the project says, and a worktree checkout is marked', () => {
    fakeEnv.projectRootLabel = (path) => (path === '/work/demo' ? 'Demo · repos/web' : null);
    fakeEnv.projectFolderMode = () => 'worktree';
    const folder = firstFolder([folderData('/work/demo', [sessionData('a')])]);
    expect(folder.shortName).toBe('Demo · repos/web');
    expect(folder.inProject).toBe(true);
    expect(folder.branchMark).toBe(true);
    fakeEnv.projectFolderMode = () => 'plain';
    expect(firstFolder([folderData('/work/demo', [sessionData('a')])]).branchMark).toBe(false);
  });

  test('the task button of a header is kept as markup', () => {
    fakeEnv.createProjectTaskButton.mockImplementation(() => {
      const button = document.createElement('button');
      button.className = 'project-task-btn';
      return button;
    });
    expect(firstFolder([folderData('/work/demo', [sessionData('a')])]).taskButtonHtml).toBe('<button class="project-task-btn"></button>');
  });

  test('a folder only its name matched starts collapsed, and a stale one too', () => {
    const matched = folderData('/work/demo', [], { _projectMatchedOnly: true });
    expect(firstFolder([matched]).collapsed).toBe(true);
    const stale = folderData('/work/demo', [sessionData('a', { modified: '2026-04-01T10:00:00.000Z' })]);
    expect(firstFolder([stale]).collapsed).toBe(true);
    const recent = folderData('/work/demo', [sessionData('a')]);
    expect(firstFolder([recent]).collapsed).toBe(false);
    expect(firstFolder([folderData('/work/demo', [])]).collapsed).toBe(false);
  });

  test('a search or a filter keeps a stale folder open', () => {
    const stale = folderData('/work/demo', [sessionData('a', { modified: '2026-04-01T10:00:00.000Z' })]);
    fakeEnv.searchMatchIds = new Set(['a']);
    expect(firstFolder([stale]).collapsed).toBe(false);
    fakeEnv.searchMatchIds = null;
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, pinned: 'unpinned' };
    expect(firstFolder([stale]).collapsed).toBe(false);
  });

  test('a folder with every session filtered out is not drawn', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    fakeEnv.activePtyIds.add('b');
    const model = projectsModel([folderData('/work/a', [sessionData('a')]), folderData('/work/b', [sessionData('b')])], true);
    expect(model.folders?.map((f) => f.project.projectPath)).toEqual(['/work/b']);
    expect(model.sortedOrder.map((entry) => entry.projectPath)).toEqual(['/work/b']);
  });

  test('a Claude worktree sits under its folder, with its own list, and not at the top', () => {
    fakeEnv.createProjectTaskButton.mockImplementation((_project, worktree) => {
      const button = document.createElement('button');
      button.className = worktree ? 'wt-task' : 'folder-task';
      return button;
    });
    const wt = folderData(WT, [sessionData('w1', { projectPath: WT })]);
    const model = projectsModel([wt, folderData('/work/demo', [sessionData('a')])], true);
    expect(model.folders?.map((f) => f.id)).toEqual(['project-_work_demo']);
    const worktree = model.folders?.at(0)?.worktrees.at(0);
    expect(worktree).toMatchObject({
      id: 'project-_work_demo__claude_worktrees_feat',
      name: 'feat',
      taskButtonHtml: '<button class="wt-task"></button>',
      collapsed: false,
    });
    expect(worktree?.list).toMatchObject({ kind: 'worktree', folderKey: 'project-_work_demo__claude_worktrees_feat' });
    expect(worktree?.project).toBe(wt);
    expect(model.shown.map((s) => s.sessionId)).toEqual(['a', 'w1']);
    expect(model.sortedOrder.map((entry) => entry.projectPath)).toEqual(['/work/demo', WT]);
    expect([...model.keys]).toContain('ph-' + (worktree?.id ?? ''));
  });

  test('two worktrees of one folder sit under it in the order given', () => {
    const second = '/work/demo/.claude/worktrees/fix';
    const folder = firstFolder([folderData('/work/demo', [sessionData('a')]), folderData(WT, [sessionData('w1')]), folderData(second, [sessionData('w2')])]);
    expect(folder.worktrees.map((wt) => wt.name)).toEqual(['feat', 'fix']);
  });

  test('a stale worktree starts collapsed, and one with every session filtered out is not drawn', () => {
    const stale = folderData(WT, [sessionData('w1', { modified: '2026-04-01T10:00:00.000Z' })]);
    expect(firstFolder([folderData('/work/demo', [sessionData('a')]), stale]).worktrees.at(0)?.collapsed).toBe(true);
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    fakeEnv.activePtyIds.add('a');
    expect(firstFolder([folderData('/work/demo', [sessionData('a')]), stale]).worktrees).toEqual([]);
  });

  test('the folders keep the order the page saved, new ones first', () => {
    fakeEnv.sortedOrder = [
      { projectPath: '/work/c', itemIds: [] },
      { projectPath: '/work/a', itemIds: [] },
    ];
    const folders = ['a', 'b', 'c', 'd'].map((name) => folderData(`/work/${name}`, [sessionData(name)]));
    expect(projectsModel(folders, false).folders?.map((f) => f.shortName)).toEqual(['work/b', 'work/d', 'work/c', 'work/a']);
    expect(projectsModel(folders.slice(0, 3).reverse(), false).folders?.map((f) => f.shortName)).toEqual(['work/b', 'work/c', 'work/a']);
    expect(projectsModel(folders, true).folders?.map((f) => f.shortName)).toEqual(['work/a', 'work/b', 'work/c', 'work/d']);
  });

  test('nothing saved keeps the order it is given', () => {
    const folders = ['b', 'a'].map((name) => folderData(`/work/${name}`, [sessionData(name)]));
    expect(projectsModel(folders, false).folders?.map((f) => f.shortName)).toEqual(['work/b', 'work/a']);
  });
});

describe('flatModel', () => {
  test("every folder's sessions in one list, each naming its folder", () => {
    const model = flatModel([folderData('/work/demo', [sessionData('a', { modified: '2026-06-15T10:00:00.000Z' })]), folderData(WT, [sessionData('w', { modified: '2026-06-15T09:00:00.000Z' })])], true);
    expect(model.folders).toBeNull();
    expect(model.flat).toMatchObject({ id: 'sessions-flat', folderKey: 'flat', kind: 'flat' });
    expect(model.flat?.visible.map((item) => (item.kind === 'session' ? item.folderLabel : ''))).toEqual(['work/demo', 'demo/feat']);
    expect(model.sortedOrder).toEqual([{ projectPath: '__flat__', itemIds: ['si-a', 'si-w'] }]);
    expect(model.shown.map((s) => s.sessionId)).toEqual(['a', 'w']);
    expect([...model.keys]).toEqual(['older-flat']);
    expect([...model.ids].sort((a, b) => a.localeCompare(b))).toEqual(['si-a', 'si-w']);
  });

  test('a filter that leaves nothing leaves no list', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    const model = flatModel([folderData('/work/demo', [sessionData('a')])], true);
    expect(model).toMatchObject({ folders: null, flat: null, sortedOrder: [], shown: [] });
    expect([...model.keys]).toEqual([]);
  });

  test('no folders, no list', () => {
    expect(flatModel([], true).flat?.visible).toEqual([]);
  });
});

test('with a grouping chosen the list has a heading over each group, older rows too', () => {
  fakeEnv.grouping.mockReturnValue(unchecked<never>((sessions: { sessionId: string }[]) => [{ title: 'All', sessions }]));
  const list = flatModel([folderData('/work/demo', [sessionData('a'), sessionData('old', { modified: '2025-01-01T00:00:00.000Z' })])], true).flat;
  expect(Object.values(list?.headings ?? {}).map((heading) => heading.title)).toEqual(['All', 'All']);
});
