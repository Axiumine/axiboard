// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's page: renderOverview draws the header and the tab bar, then hands the body to the renderer of the
// tab on screen; renderPlanMeta counts the Plan and Todos tabs (the archive counted with the plan). The tabs' own
// renderers and the header are stand-ins.
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf, instance } from '../../../../testing/must';

const h = await vi.hoisted(async () => {
  const { spies: fns } = await import('../../../../testing/project-page-spies');
  return {
    call: {
      ...fns(
        'selectedProject',
        'hideSessionHoverPreview',
        'projectTab',
        'setProjectTab',
        'projectTabSession',
        'runningTasksFor',
        'projectSessionsAll',
        'groupState',
        'renderNoteWindow',
        'renderSettings',
        'renderFilesTab',
        'renderPlanTab',
        'renderProjectGitWorkspace',
        'renderFactoryTab',
        'renderMergeQueueTab',
        'renderKnowledgeTab',
        'renderEnvTab',
        'setupWindowPin',
        'loadProjectFiles',
        'parsePlan',
        'parseTodos',
        'fileContent',
        'archivedCounts',
      ),
      renderActivityTab: vi.fn<(project: unknown, body: unknown, onLeave: () => void) => void>(),
    },
    maybe: fns('projectHasOpenSessions', 'bindRepoWebLinks'),
    own: fns('showProjectTab', 'renderGitCompareWindow', 'renderGitFileWindow', 'renderGitChangesWindow', 'renderOverviewBody', 'renderPlanMeta', 'applyGitStatus'),
    paint: vi.fn<(...args: unknown[]) => unknown>(),
    loadGit: vi.fn<(...args: unknown[]) => unknown>(),
    closeUnchanged: vi.fn(),
    followVisit: vi.fn(),
    /** The projects whose widgets were taken away. */
    left: [] as string[],
    headers: [] as Array<Record<string, unknown>>,
    state: { ui: { working: true }, win: null as null | Record<string, unknown>, viewer: null as null | HTMLElement, planTabs: new Set(['plan', 'todos']) },
  };
});

vi.mock('./ProjectHeader', () => ({
  ProjectHeader: (props: Record<string, unknown>) => {
    h.headers.push(props);
    return (
      <div className="stub-header">
        <div className="ws-tabs"></div>
        <div className="ws-chips"></div>
        <span id="ws-tab-plan-meta"></span>
        <span id="ws-tab-todos-meta"></span>
      </div>
    );
  },
}));
vi.mock('./ProjectWindowHeader', () => ({
  ProjectWindowHeader: () => <div className="stub-window-header"></div>,
  windowHeaderModel: (_project: unknown, tabName: string) => ({ tabName }),
}));
vi.mock('../overview/OverviewGrid', async () => {
  const { useEffect } = await import('react');
  return {
    OverviewGrid: ({ project: shown }: { project: { id: string } }) => {
      useEffect(
        () => () => {
          h.left.push(shown.id);
        },
        [shown.id],
      );
      return <i className="stub-widgets">{shown.id}</i>;
    },
  };
});
vi.mock('../overview/edit/open-edits', () => ({ closeUnchanged: h.closeUnchanged }));
vi.mock('./project-visit', () => ({ followVisit: h.followVisit }));
vi.mock('./folder-git', () => ({ paintFolderChipLabels: h.paint, loadProjectGit: h.loadGit }));
vi.mock('./project-window', () => ({ projectWindow: () => h.state.win }));
vi.mock('./shell-page', () => ({ call: h.call, maybe: h.maybe, state: { planTabs: () => h.state.planTabs } }));
vi.mock('./shell-calls', () => ({ own: h.own }));
vi.mock('./shell-state', () => ({ projectViewerEl: () => h.state.viewer, ui: () => h.state.ui }));

import { renderOverview, renderOverviewBody, renderPlanMeta } from './overview-page';
import type { ShellProject } from './shell-state';
import { must } from '../../../../testing/dom-query';
import { partly, unchecked } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha', tracks: [], sessions: [] });
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
let viewer: HTMLElement;
const bodyOf = (): HTMLElement => {
  const found = viewer.querySelector<HTMLElement>('#ws-body');
  if (!found) throw new Error('The page has no body');
  return found;
};
const all = (...mocks: Array<{ mockReset(): unknown }>): void => {
  for (const mock of mocks) mock.mockReset();
};

beforeEach(() => {
  for (const group of [h.call, h.maybe, h.own]) all(...Object.values(group));
  all(h.paint, h.loadGit);
  h.headers.length = 0;
  document.body.replaceChildren();
  viewer = document.createElement('div');
  viewer.id = 'project-viewer';
  document.body.append(viewer);
  Object.assign(h.state, { ui: { working: true }, win: null, viewer });
  h.call.selectedProject.mockReturnValue(project);
  h.call.projectTab.mockReturnValue('overview');
  h.call.projectTabSession.mockReturnValue(null);
  h.call.runningTasksFor.mockReturnValue(2);
  h.call.projectSessionsAll.mockReturnValue([]);
  h.call.groupState.mockReturnValue('idle');
  h.call.loadProjectFiles.mockResolvedValue(undefined);
  h.call.parsePlan.mockReturnValue({ phases: [], done: 0 });
  h.call.parseTodos.mockReturnValue([]);
  h.call.archivedCounts.mockReturnValue({ phases: 0, phasesDone: 0, todos: 0, todosDone: 0 });
  h.loadGit.mockResolvedValue(false);
});

describe('renderOverview', () => {
  test('draws nothing without a project or a page', () => {
    h.call.selectedProject.mockReturnValue(null);
    renderOverview();
    h.call.selectedProject.mockReturnValue(project);
    h.state.viewer = null;
    renderOverview();
    expect([h.call.hideSessionHoverPreview.mock.calls.length, viewer.childElementCount]).toEqual([0, 0]);
  });

  test("draws the header with what the page knows of the project, and the Overview tab's body", async () => {
    h.call.projectTabSession.mockReturnValue({ sessionId: 'S1' });
    renderOverview();
    expect(viewer.querySelector('.stub-header')).not.toBeNull();
    expect(h.headers.at(-1)).toMatchObject({ project, tabName: 'overview', tabSession: { sessionId: 'S1' }, showSessionTab: true, running: 2, state: 'idle', tabsScroll: 0 });
    expect([h.call.hideSessionHoverPreview.mock.calls.length, h.own.renderOverviewBody.mock.calls]).toEqual([1, [[project, bodyOf()]]]);
    expect([h.paint.mock.calls[0]?.[1], h.maybe.bindRepoWebLinks.mock.calls[0]?.[0]]).toEqual([viewer.querySelector('.ws-chips'), viewer.querySelector('.ws-chips')]);
    await flush();
    expect(h.own.renderPlanMeta).toHaveBeenCalledWith(project);
  });

  test('the Session tab is shown while sessions are open, and falls back to the Overview outside the working layout', () => {
    h.call.projectTab.mockReturnValue('session');
    h.state.ui = { working: false };
    renderOverview();
    expect(h.call.setProjectTab).toHaveBeenCalledWith(project, 'overview');
    expect(h.headers.at(-1)).toMatchObject({ showSessionTab: true });
    h.state.ui = { working: true };
    h.call.projectTab.mockReturnValue('overview');
    h.maybe.projectHasOpenSessions.mockReturnValue(true);
    renderOverview();
    expect(h.headers.at(-1)).toMatchObject({ showSessionTab: true });
    h.maybe.projectHasOpenSessions.mockReturnValue(false);
    renderOverview();
    expect(h.headers.at(-1)).toMatchObject({ showSessionTab: false });
  });

  test('the tab bar keeps where it was scrolled to', () => {
    renderOverview();
    Object.defineProperty(viewer.querySelector('.ws-tabs'), 'scrollLeft', { value: 40 });
    renderOverview();
    expect(h.headers.at(-1)).toMatchObject({ tabsScroll: 40 });
  });

  test('the body of a tab drawn in place stays between draws, and the others have a new one', () => {
    renderOverview();
    const first = bodyOf();
    renderOverview();
    expect(bodyOf()).toBe(first);
    h.call.projectTab.mockReturnValue('files');
    renderOverview();
    const files = bodyOf();
    renderOverview();
    expect(bodyOf()).not.toBe(files);
  });

  test.each([
    ['session', 'none'],
    ['settings', 'renderSettings'],
    ['files', 'renderFilesTab'],
    ['plan', 'renderPlanTab'],
    ['todos', 'renderPlanTab'],
    ['git', 'renderProjectGitWorkspace'],
    ['factory', 'renderFactoryTab'],
    ['queue', 'renderMergeQueueTab'],
    ['activity', 'renderActivityTab'],
    ['knowledge', 'renderKnowledgeTab'],
    ['env', 'renderEnvTab'],
  ])('the %s tab is drawn by %s', (tab, renderer) => {
    h.call.projectTab.mockReturnValue(tab);
    renderOverview();
    const drawn = Object.entries(h.call)
      .filter(([name, mock]) => name.startsWith('render') && mock.mock.calls.length)
      .map(([name]) => name);
    expect(drawn).toEqual(renderer === 'none' ? [] : [renderer]);
    expect(h.own.renderOverviewBody).not.toHaveBeenCalled();
    if (renderer === 'renderPlanTab') expect(h.call.renderPlanTab).toHaveBeenCalledWith(project, bodyOf(), tab);
  });

  test('the Activity tab is given the way back to the Overview, for when the project turns it off', () => {
    h.call.projectTab.mockReturnValue('activity');
    renderOverview();
    expect(h.call.renderActivityTab).toHaveBeenCalledWith(project, bodyOf(), expect.any(Function));
    expect(h.own.showProjectTab).not.toHaveBeenCalled();
    must(h.call.renderActivityTab.mock.calls[0])[2]();
    expect(h.own.showProjectTab).toHaveBeenCalledWith(project, 'overview');
  });

  const GIT_WINDOWS: Array<[Record<string, unknown>, 'renderGitCompareWindow' | 'renderGitFileWindow' | 'renderGitChangesWindow']> = [
    [{ tab: 'git', compare: {} }, 'renderGitCompareWindow'],
    [{ tab: 'git', file: {} }, 'renderGitFileWindow'],
    [{ tab: 'git', changes: {} }, 'renderGitChangesWindow'],
  ];
  test.each(GIT_WINDOWS)('a project window with %j draws the Git tab with %s', (win, renderer) => {
    h.state.win = win;
    h.call.projectTab.mockReturnValue('git');
    renderOverview();
    expect(h.own[renderer]).toHaveBeenCalledWith(project, bodyOf());
    expect([h.call.renderProjectGitWorkspace.mock.calls.length, h.call.setupWindowPin.mock.calls.length, h.paint.mock.calls.length]).toEqual([0, 1, 0]);
    expect(viewer.querySelector('.stub-window-header')).not.toBeNull();
  });

  test("a project window's Git tab with none of them is the workspace, and its note tab is the note", () => {
    h.state.win = { tab: 'git' };
    h.call.projectTab.mockReturnValue('git');
    renderOverview();
    expect(h.call.renderProjectGitWorkspace).toHaveBeenCalledWith(project, bodyOf());
    h.state.win = { tab: 'note' };
    h.call.projectTab.mockReturnValue('overview');
    renderOverview();
    expect(h.call.renderNoteWindow).toHaveBeenCalledWith(project, bodyOf());
    expect(h.call.setupWindowPin.mock.calls).toHaveLength(2);
  });

  test('the plan meta and the git status follow the files and the repository, for the project on screen only', async () => {
    h.loadGit.mockResolvedValue(true);
    renderOverview();
    await flush();
    expect([h.own.renderPlanMeta.mock.calls, h.own.applyGitStatus.mock.calls]).toEqual([[[project]], [[project]]]);
    all(h.own.renderPlanMeta, h.own.applyGitStatus);
    h.call.selectedProject.mockReturnValueOnce(project).mockReturnValue({ id: 'p2' });
    renderOverview();
    await flush();
    expect([h.own.renderPlanMeta.mock.calls.length, h.own.applyGitStatus.mock.calls.length]).toEqual([0, 0]);
    h.loadGit.mockResolvedValue(false);
    h.call.selectedProject.mockReturnValue(project);
    renderOverview();
    await flush();
    expect(h.own.applyGitStatus).not.toHaveBeenCalled();
  });
});

describe('the Overview tab', () => {
  beforeEach(() => {
    all(h.closeUnchanged, h.followVisit);
    h.own.renderOverviewBody.mockImplementation((shown, body) => {
      renderOverviewBody(unchecked<ShellProject>(shown), instance(body, HTMLElement));
    });
  });
  const leave = (tab: string): void => {
    h.call.projectTab.mockReturnValue(tab);
    act(renderOverview);
  };

  test('its widgets stay when the page is drawn again around them, and end when another tab takes their place', () => {
    act(renderOverview);
    const widgets = must(viewer.querySelector('.stub-widgets'));
    h.left.length = 0;
    act(renderOverview);
    expect(viewer.querySelector('.stub-widgets')).toBe(widgets);
    expect([h.left, callsOf(h.closeUnchanged).length]).toEqual([[], 0]);
    leave('files');
    expect(viewer.querySelector('.stub-widgets')).toBeNull();
    // What was being composed with nothing in it goes with them, once.
    expect([h.left, callsOf(h.closeUnchanged).length]).toEqual([['p1'], 1]);
    leave('git');
    expect([h.left, callsOf(h.closeUnchanged).length]).toEqual([['p1'], 1]);
  });

  test('another project has widgets of its own', () => {
    act(renderOverview);
    h.left.length = 0;
    h.call.selectedProject.mockReturnValue({ ...project, id: 'p2' });
    act(renderOverview);
    expect(must(viewer.querySelector('.stub-widgets')).textContent).toBe('p2');
    expect(h.left.filter((id) => id === 'p1')).toHaveLength(1);
    leave('files');
  });

  test('each draw of the page may begin or end a visit', () => {
    act(renderOverview);
    leave('files');
    expect(h.followVisit).toHaveBeenCalledTimes(2);
  });
});

describe('renderPlanMeta', () => {
  beforeEach(() => {
    viewer.innerHTML = '<span id="ws-tab-plan-meta">x</span><span id="ws-tab-todos-meta">x</span>';
  });
  const metas = (): Array<string | null> => ['#ws-tab-plan-meta', '#ws-tab-todos-meta'].map((selector) => viewer.querySelector(selector)?.textContent ?? null);

  test('counts the phases done of all, the archive with them, and the open todos', () => {
    h.call.parsePlan.mockReturnValue({ phases: [{}, {}], done: 1 });
    h.call.archivedCounts.mockReturnValue({ phases: 3, phasesDone: 3, todos: 0, todosDone: 0 });
    h.call.parseTodos.mockReturnValue([{ done: false }, { done: true }, { done: false }]);
    renderPlanMeta(project);
    expect(metas()).toEqual(['4/5', '2']);
    expect(h.call.archivedCounts).toHaveBeenCalledWith(project);
    expect(h.call.fileContent.mock.calls).toEqual([
      [project, 'plan-tracker.md'],
      [project, 'todos.md'],
    ]);
  });

  test('a project with no phases and no open todos has empty notes', () => {
    renderPlanMeta(project);
    expect(metas()).toEqual(['', '']);
  });

  test('a page without the notes, or without a viewer, is left alone', () => {
    viewer.replaceChildren();
    renderPlanMeta(project);
    h.state.viewer = null;
    renderPlanMeta(project);
    expect(viewer.childElementCount).toBe(0);
  });
});
