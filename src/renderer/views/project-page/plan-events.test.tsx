// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-events.ts: what the page does when main says a plan or a note changed, or a session still wrote one of the plan's old files.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    call: spyBag('findTreeProject', 'projectTab', 'renderPlanTab', 'selectedProject'),
    pageState: spyBag('planTabs'),
    shell: spyBag('editingInPage', 'renderOverview', 'renderPlanMeta'),
    own: spyBag('loadProjectFiles', 'planState'),
    lexical: spyBag('activeTab', 'cachedProjectTree', 'cachedProjectTreeAll'),
    more: spyBag('refreshProjectCounts'),
  };
});
const mocks = vi.hoisted(() => ({ ui: { working: false }, viewer: { current: null as HTMLElement | null } }));

vi.mock('./shell-page', () => ({ call: bags.call, state: bags.pageState }));
vi.mock('./shell-calls', () => ({ own: bags.shell }));
vi.mock('./shell-state', () => ({ ui: () => mocks.ui, projectViewerEl: () => mocks.viewer.current }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./tabs-page', () => ({ lexical: bags.lexical, more: bags.more }));

import { onProjectNoteChanged, onProjectPlanChanged, onProjectPlanStraggler } from './plan-events';

const { call, pageState, shell, own, lexical, more } = bags;
const project = { id: 'p1' };
let viewer: HTMLElement;

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
  viewer = document.createElement('div');
  viewer.innerHTML = '<div id="ws-body"></div>';
  document.body.append(viewer);
  mocks.viewer.current = viewer;
  mocks.ui.working = false;
  call.findTreeProject.mockReturnValue(project);
  call.selectedProject.mockReturnValue(project);
  call.projectTab.mockReturnValue('plan');
  own.loadProjectFiles.mockResolvedValue(undefined);
  lexical.activeTab.mockReturnValue('projects');
  shell.editingInPage.mockReturnValue(false);
  pageState.planTabs.mockReturnValue(new Set(['plan', 'todos']));
});

describe('onProjectPlanChanged', () => {
  test('a project the tree does not have is left alone', async () => {
    call.findTreeProject.mockReturnValue(null);
    onProjectPlanChanged('gone');
    await settle();
    expect(own.loadProjectFiles).not.toHaveBeenCalled();
  });

  test('refetches the files, counts the plan again and draws the plan tab that is open', async () => {
    onProjectPlanChanged('p1');
    await settle();
    expect(own.loadProjectFiles).toHaveBeenCalledWith(project, { force: true });
    expect(more.refreshProjectCounts).toHaveBeenCalledWith('p1');
    expect(call.renderPlanTab).toHaveBeenCalledWith(project, viewer.querySelector('#ws-body'), 'plan');
    expect(shell.renderOverview).not.toHaveBeenCalled();
  });

  test('a tab that is not a plan tab draws the Overview', async () => {
    call.projectTab.mockReturnValue('files');
    onProjectPlanChanged('p1');
    await settle();
    expect(shell.renderOverview).toHaveBeenCalledTimes(1);
    expect(call.renderPlanTab).not.toHaveBeenCalled();
  });

  test('the Sessions tab is a page of the project too', async () => {
    lexical.activeTab.mockReturnValue('sessions');
    onProjectPlanChanged('p1');
    await settle();
    expect(call.renderPlanTab).toHaveBeenCalledTimes(1);
  });

  test('a working layout updates only the plan meta', async () => {
    mocks.ui.working = true;
    onProjectPlanChanged('p1');
    await settle();
    expect(shell.renderPlanMeta).toHaveBeenCalledWith(project);
    expect(call.renderPlanTab).not.toHaveBeenCalled();
  });

  test.each([
    ['another project is selected', () => call.selectedProject.mockReturnValue({ id: 'p2' })],
    ['no project is selected', () => call.selectedProject.mockReturnValue(null)],
    ['another sidebar tab is open', () => lexical.activeTab.mockReturnValue('plans')],
    ['the user is typing in the page', () => shell.editingInPage.mockReturnValue(true)],
    [
      'the page is hidden',
      () => {
        viewer.style.display = 'none';
      },
    ],
    [
      'the page has no viewer',
      () => {
        mocks.viewer.current = null;
      },
    ],
  ])('draws nothing when %s, but still counts the plan', async (_name, change) => {
    change();
    onProjectPlanChanged('p1');
    await settle();
    expect(more.refreshProjectCounts).toHaveBeenCalledWith('p1');
    expect(call.renderPlanTab).not.toHaveBeenCalled();
    expect(shell.renderOverview).not.toHaveBeenCalled();
    expect(shell.renderPlanMeta).not.toHaveBeenCalled();
  });
});

describe('onProjectPlanStraggler', () => {
  test('a project the tree does not have is left alone', () => {
    call.findTreeProject.mockReturnValue(null);
    onProjectPlanStraggler('gone', { file: 'todos.md' });
    expect(own.planState).not.toHaveBeenCalled();
    expect(own.loadProjectFiles).not.toHaveBeenCalled();
  });

  test('remembers which session wrote which file, once, and refreshes the tab', () => {
    const kept: { writers?: Array<{ file: string; sessionId: string | null }> } = {};
    own.planState.mockReturnValue(kept);
    onProjectPlanStraggler('p1', { file: 'todos.md', sessionId: 's1' });
    onProjectPlanStraggler('p1', { file: 'todos.md', sessionId: 's1' });
    onProjectPlanStraggler('p1', { file: 'plan-tracker.md', sessionId: 's1' });
    expect(kept.writers).toEqual([
      { file: 'todos.md', sessionId: 's1' },
      { file: 'plan-tracker.md', sessionId: 's1' },
    ]);
    expect(own.loadProjectFiles).toHaveBeenCalledTimes(3);
  });

  test('adds to the writers the state already has, and names what the answer does not', () => {
    const writers = [{ file: 'a', sessionId: null }];
    own.planState.mockReturnValue({ writers });
    onProjectPlanStraggler('p1', { file: 7, sessionId: 9 });
    onProjectPlanStraggler('p1', null);
    expect(writers).toEqual([
      { file: 'a', sessionId: null },
      { file: 'a plan file', sessionId: null },
    ]);
  });
});

describe('onProjectNoteChanged', () => {
  type Tree = { projects: Array<{ id: string; hasNote?: unknown }> };
  function trees(): [Tree, Tree] {
    return [{ projects: [{ id: 'p1' }, { id: 'p2' }] }, { projects: [{ id: 'p1' }] }];
  }

  test('moves the note flag of the project in both trees, and the dot of the selected one', () => {
    const [tree, all] = trees();
    lexical.cachedProjectTree.mockReturnValue(tree);
    lexical.cachedProjectTreeAll.mockReturnValue(all);
    viewer.innerHTML = '<div id="ws-note"><span class="ws-note-dot" hidden></span></div>';
    onProjectNoteChanged('p1', true);
    expect(tree.projects).toEqual([{ id: 'p1', hasNote: true }, { id: 'p2' }]);
    expect(all.projects).toEqual([{ id: 'p1', hasNote: true }]);
    const dot = must(viewer.querySelector<HTMLElement>('.ws-note-dot'));
    expect(dot.hidden).toBe(false);
    onProjectNoteChanged('p1', false);
    expect(dot.hidden).toBe(true);
  });

  test('a project in neither tree, a tree with no projects, or no tree changes no flag', () => {
    const [tree] = trees();
    lexical.cachedProjectTree.mockReturnValue(tree);
    lexical.cachedProjectTreeAll.mockReturnValue({});
    call.selectedProject.mockReturnValue(null);
    onProjectNoteChanged('p9', true);
    expect(tree.projects).toEqual([{ id: 'p1' }, { id: 'p2' }]);
    lexical.cachedProjectTree.mockReturnValue(null);
    onProjectNoteChanged('p1', true);
  });

  test('leaves the dot alone for a project that is not on screen, or a page without the Note button', () => {
    viewer.innerHTML = '<div id="ws-note"><span class="ws-note-dot" hidden></span></div>';
    call.selectedProject.mockReturnValue({ id: 'p2' });
    onProjectNoteChanged('p1', true);
    expect(must(viewer.querySelector<HTMLElement>('.ws-note-dot')).hidden).toBe(true);
    call.selectedProject.mockReturnValue(project);
    viewer.replaceChildren();
    onProjectNoteChanged('p1', true);
    mocks.viewer.current = null;
    onProjectNoteChanged('p1', true);
    expect(viewer.children).toHaveLength(0);
  });
});
