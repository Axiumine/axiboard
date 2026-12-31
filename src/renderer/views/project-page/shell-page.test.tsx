// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-page.ts: the table of calls the project page's shell makes to the rest of the page. Every module it reaches is a set of
// spies that answer with their own name and the arguments they got, so each entry is proven to go to the function of its
// name, with what the caller passed, and the lazy lookup is proven to happen when the call is made.
import { describe, expect, test, vi } from 'vitest';

const spies = vi.hoisted(() => {
  const make = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  const table = (...names: string[]): Record<string, ReturnType<typeof make>> => Object.fromEntries(names.map((name) => [name, make(name)]));
  return { make, table };
});

vi.mock('../../app/shell/state', () => ({ app: { visibleSessionCount: 7 }, el: vi.fn((name: string) => ({ element: name })) }));
vi.mock('../../app/shell/activity', () => spies.table('sessionEventTime'));
vi.mock('../../terminal/terminal-manager', () => spies.table('fitAndScroll'));
vi.mock('../../ui/tool-window', () => spies.table('setupWindowPin'));
vi.mock('../../ui/context-menu', () => spies.table('showContextMenu'));
vi.mock('../../../../shared/src/plan-parser', () => spies.table('parsePlan', 'parseTodos'));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () =>
    spies.table(
      'selectedProject',
      'findTreeProject',
      'projectNavigation',
      'projectTab',
      'setProjectTab',
      'projectTabSession',
      'rememberProjectOverview',
      'rememberProjectSession',
      'showTabSession',
      'projectForSession',
      'projectSessionsAll',
      'archivedSessionsOf',
      'sessionState',
      'sessionTitle',
      'sessionTabState',
      'groupState',
      'stateDot',
      'markHtml',
      'trackColors',
      'taskPseudoProject',
      'runningTasksFor',
      'scheduleButtonHtml',
      'updateProjectStatusDots',
      'updateProjectHeaderStatus',
      'hideSessionHoverPreview',
      'buildSessionRow',
      'saveProjectsUi',
      'launchFromTrack',
    ),
}));
vi.mock('../project-flows/island', () => ({
  projectFlows: () => spies.table('projectStatusChip', 'detachFolderFlow', 'promptNewTrack'),
}));
vi.mock('../projects/ui-state', () => ({ PLAN_TABS: new Set(['plan', 'todos']) }));
vi.mock('../projects/drawers-model', () => spies.table('groupSessions', 'paneGroupMode', 'sessionsWithoutProject'));
vi.mock('../projects/drawers-render', () => spies.table('refreshProjectDrawer', 'refreshProjectDrawers', 'setSessionGroupMode'));
vi.mock('../projects/list-render', () => spies.table('renderProjectList'));
vi.mock('../projects/menus-items', () => spies.table('attachFolderAsk', 'projectMenuItems', 'showNewSessionMenu', 'trackMenuItems'));
vi.mock('../files/note-panel', () => spies.table('openProjectNote', 'renderNoteWindow'));
vi.mock('../schedules/schedule-menus', () => spies.table('showProjectScheduleMenu'));
vi.mock('../task-runner/task-runner', () => spies.table('showTaskPopover', 'taskViewOnScreen'));
vi.mock('../project-files/files-tab', () => spies.table('drawWithFilesViewFromMain', 'leaveFilesViewForWindow', 'renderFilesTab'));
vi.mock('../git-workspace/workspace', () => spies.table('renderProjectGitWorkspace', 'projectGitView'));
vi.mock('../knowledge/state', () => spies.table('renderKnowledgeTab'));
vi.mock('../project-env/env-island', () => spies.table('renderEnvTab'));
vi.mock('../factory/factory-island', () => spies.table('renderFactoryTab'));
vi.mock('../merge-queue/merge-queue-island', () => spies.table('renderMergeQueueTab'));
vi.mock('../activity/activity-island', () => spies.table('renderActivityTab'));
vi.mock('../project-env/island', () => ({ repoWebLinks: () => spies.table('repoWebLinkHtml', 'bindRepoWebLinks') }));
vi.mock('../git-graph/compare/compare', () => spies.table('gitGraphRenderCompareView'));
vi.mock('../git-graph/file-view', () => spies.table('gitGraphRenderFileWindow'));
vi.mock('../git-changes/GitChangesView', () => spies.table('renderProjectGitTab'));
vi.mock('../plans/controller', () => spies.table('hideAllViewers'));
vi.mock('../worktrees/worktrees-tab', () => spies.table('applyWorktreeSessionCounts'));
vi.mock('../sessions-tab/sessions-tab', () => spies.table('projectHasOpenSessions', 'setSessionsTabMode', 'sessionsTabMode', 'showProjectCards', 'showProjectChat', 'showProjectTerminal', 'syncSessionsBar'));
vi.mock('../overview/overview', () => spies.table('closeSessionOverview', 'isSessionOverviewOpen', 'overviewProjectScope'));
vi.mock('./project-files', () => spies.table('archivedCounts', 'loadProjectFiles', 'fileContent'));
vi.mock('./plan-tab', () => spies.table('renderPlanTab'));
vi.mock('./settings', () => spies.table('renderSettings'));

import { PLAN_TABS } from '../projects/ui-state';
import { call, maybe, state } from './shell-page';
import { forwardEntries } from '../../../../testing/project-page-forwards';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireSessions } from '../../app/wire/sessions';

wireProjectPage();
wireSessions();

describe('shell-page: the page state', () => {
  test('reads each value when it is asked for', () => {
    expect(state.projectsContent()).toEqual({ element: 'projectsContent' });
    expect(state.visibleSessionCount()).toBe(7);
    expect(state.activeTaskView()).toEqual({ name: 'taskViewOnScreen', args: [] });
    expect(state.planTabs()).toBe(PLAN_TABS);
  });
});

describe('shell-page: call', () => {
  const entries = forwardEntries(call);

  test('has its entries', () => {
    expect(entries.length).toBeGreaterThan(50);
  });

  test.each(entries)('%s goes to the function of its name with the arguments it was given', (name, forward) => {
    expect(forward('first', 2)).toEqual({ name, args: ['first', 2] });
  });
});

describe('shell-page: maybe', () => {
  const entries = forwardEntries({ ...maybe });

  test('has its entries', () => {
    expect(entries.length).toBeGreaterThan(10);
  });

  test.each(entries)('%s goes to the function of its name with the arguments it declares', (name, forward) => {
    const given = ['first', 2].slice(0, forward.length);
    expect(forward(...given)).toEqual({ name, args: given });
  });
});
