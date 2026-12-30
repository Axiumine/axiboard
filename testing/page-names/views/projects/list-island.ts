// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/projects/list-island.ts (legacy projects-view.js, "Sidebar: the project list" ... "Session lists"
// and "Menus"): the same names and signatures the other scripts called by name, for the tests that drive a page by them
// (testing/page-names/README.md). selectProject: with the sidebar's reveal (views/sidebar/reveal.ts).
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import { GROUP_MODES, PANE_GROUP_LIMIT, groupSessions, otherFolderOpen, otherSessionsOpen, paneGroupMode, projectDrawerOpen, projectDrawerStats, projectSearchMatches, sessionsWithoutProject, startOfDay, timeBucket, trackCwdLabel } from '../../../../src/renderer/views/projects/drawers-model';
import {
  buildOtherSessionsDrawer,
  buildProjectDrawer,
  buildSessionPaneList,
  loadProjectCounts,
  projectsTabNavRows,
  refreshProjectCounts,
  refreshProjectDrawer,
  refreshProjectDrawers,
  renderProjectDrawer,
  replaceDrawerContent,
  selectProject,
  setSessionGroupMode,
  toggleOtherSessions,
  toggleProjectDrawer,
  workingSessionNavRows,
} from '../../../../src/renderer/views/projects/drawers-render';
import { bindProjectList, renderProjectList } from '../../../../src/renderer/views/projects/list-render';
import {
  applyProjectSubline,
  buildProjectRow,
  buildSearchSessionRow,
  projectListGroups,
  projectRowStats,
  projectSortTime,
  projectStarHtml,
  projectSubline,
  projectSublineHtml,
  projectSublineTail,
  syncProjectSide,
  toggleProjectStar,
  updateProjectTaskIndicator,
  updateProjectTaskIndicators,
} from '../../../../src/renderer/views/projects/list-rows';
import { askRepoMode } from '../../../../src/renderer/views/projects/menus-ask';
import { attachFolderAsk, forkSessionInPlace, lastAttachedFolder, newSessionItems, projectMenuItems, projectTabMenuItem, sessionMenuItems, sessionMoveItems, showNewSessionMenu, stopAllMenuItems, terminalLaunchItems, trackMenuItems } from '../../../../src/renderer/views/projects/menus-items';
import { bindOrderDrag, markOrderRow, setPinnedOrder, setStarredOrder, treeCopiesOf } from '../../../../src/renderer/views/projects/order-drag';
import { clearOrderDropMarks } from '../../../../src/renderer/views/projects/order-row';
import { pageWindow } from '../../publish';
import { keysOf } from '../../../must';

/** The functions projects-view.js defined in these sections, by their global names. */
export const PROJECT_LIST_FUNCTIONS = {
  // The list.
  projectSortTime,
  projectRowStats,
  projectSublineTail,
  projectSubline,
  projectSublineHtml,
  applyProjectSubline,
  updateProjectTaskIndicator,
  updateProjectTaskIndicators,
  projectStarHtml,
  projectListGroups,
  toggleProjectStar,
  buildProjectRow,
  syncProjectSide,
  buildSearchSessionRow,
  renderProjectList,
  bindProjectList,
  // Order by dragging.
  markOrderRow,
  clearOrderDropMarks,
  bindOrderDrag,
  treeCopiesOf,
  setStarredOrder,
  setPinnedOrder,
  // The drawers.
  projectSearchMatches,
  projectDrawerOpen,
  toggleProjectDrawer,
  projectDrawerStats,
  buildProjectDrawer,
  replaceDrawerContent,
  loadProjectCounts,
  refreshProjectCounts,
  renderProjectDrawer,
  refreshProjectDrawer,
  refreshProjectDrawers,
  sessionsWithoutProject,
  otherSessionsOpen,
  toggleOtherSessions,
  otherFolderOpen,
  buildOtherSessionsDrawer,
  projectsTabNavRows,
  workingSessionNavRows,
  selectProject,
  trackCwdLabel,
  paneGroupMode,
  setSessionGroupMode,
  startOfDay,
  timeBucket,
  groupSessions,
  buildSessionPaneList,
  // The menus.
  terminalLaunchItems,
  newSessionItems,
  showNewSessionMenu,
  lastAttachedFolder,
  attachFolderAsk,
  askRepoMode,
  stopAllMenuItems,
  projectTabMenuItem,
  projectMenuItems,
  trackMenuItems,
  sessionMoveItems,
  forkSessionInPlace,
  sessionMenuItems,
} as const;

export type ProjectListFunctionName = keyof typeof PROJECT_LIST_FUNCTIONS;
export const PROJECT_LIST_GLOBALS = keysOf(PROJECT_LIST_FUNCTIONS);

/** The tables of the sections that the pages read by their bare names (revealSessionInProjects reads PANE_GROUP_LIMIT). */
export const PROJECT_LIST_TABLES = { PANE_GROUP_LIMIT, GROUP_MODES } as const;

export function installProjectList(target: Record<string, unknown> = pageWindow()): void {
  for (const name of PROJECT_LIST_GLOBALS) {
    const fn = PROJECT_LIST_FUNCTIONS[name];
    target[name] = withReveal(name, fn);
  }
  for (const [name, value] of Object.entries(PROJECT_LIST_TABLES)) {
    Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
  }
}
