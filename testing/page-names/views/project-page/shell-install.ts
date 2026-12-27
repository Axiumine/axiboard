// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-page/shell-install.ts (the first half of legacy projects-view.js's page shell and of
// project-window.js): the main area's routing, the session hook, the project's page (header, tabs, Overview body, track
// cards), folder git state and the project's tab in a window of its own. For the tests that drive a page by them
// (testing/page-names/README.md). Functions go out under their own names; the values the other scripts read by bare name
// go on window (PROJECT_WINDOW_RUN, PROJECT_WINDOW_TAB_LABELS, PROJECT_WINDOW_TAB_ORDER, GIT_STATUS_TTL_MS), the elements
// `projectViewer` and `mainEl` as getters (looked up when read) and `workingHeaderHeight` as an accessor of the module's variable.
import { GIT_STATUS_TTL_MS, applyGitStatus, bindDetachButtons, folderBranch, folderChipLabel, folderGit, folderSettingsText, loadProjectGit } from '../../../../src/renderer/views/project-page/folder-git';
import { folderChipHtml, folderChipLabelHtml, projectWindowHeaderHtml, tabWithWindow } from '../../../../src/renderer/views/project-page/markup-strings';
import { renderOverview, renderOverviewBody, renderPlanMeta } from '../../../../src/renderer/views/project-page/overview-page';
import { PROJECT_WINDOW_TAB_LABELS, PROJECT_WINDOW_TAB_ORDER, openProjectTabWindow, renderGitCompareWindow, renderGitFileWindow, showProjectWindow, switchProjectWindowTab } from '../../../../src/renderer/views/project-page/project-window';
import { revealSessionInProjects, showTrackInDrawer, trackGroupIndex } from '../../../../src/renderer/views/project-page/reveal';
import {
  applySessionStatus,
  editingInPage,
  enterWorking,
  ensureWorkingTerminalVisible,
  hideProjectChrome,
  leaveProjectViews,
  leaveWorking,
  onMessagesShown,
  onSessionShown,
  onTaskLogShown,
  refreshProjectViews,
  showProjectHome,
  showProjectOverview,
  showProjectTab,
  showRememberedProjectView,
  syncWorkingHeaderHeight,
  workingHeaderHeight,
} from '../../../../src/renderer/views/project-page/routing';
import { buildCardSessionRow, buildTrackCard, cardSessionKey, sessionsOfTrack } from '../../../../src/renderer/views/project-page/TrackCard';

import { installProjectWindow } from './project-window';
import { pageWindow } from '../../publish';
import { keysOf } from '../../../must';

/** The functions the first half defined, by their global names. */
export const PROJECT_SHELL_FUNCTIONS = {
  // The main area.
  hideProjectChrome,
  showRememberedProjectView,
  showProjectHome,
  leaveProjectViews,
  refreshProjectViews,
  ensureWorkingTerminalVisible,
  editingInPage,
  cardSessionKey,
  applySessionStatus,
  onSessionShown,
  onMessagesShown,
  onTaskLogShown,
  enterWorking,
  syncWorkingHeaderHeight,
  leaveWorking,
  showProjectTab,
  showProjectOverview,
  // Folder git state.
  folderGit,
  folderBranch,
  folderChipLabel,
  folderChipLabelHtml,
  folderSettingsText,
  folderChipHtml,
  bindDetachButtons,
  loadProjectGit,
  applyGitStatus,
  // The page.
  renderOverview,
  renderPlanMeta,
  renderOverviewBody,
  // A tab of the project in a window of its own.
  switchProjectWindowTab,
  openProjectTabWindow,
  tabWithWindow,
  projectWindowHeaderHtml,
  renderGitCompareWindow,
  renderGitFileWindow,
  showProjectWindow,
  // Track cards.
  sessionsOfTrack,
  buildCardSessionRow,
  buildTrackCard,
  showTrackInDrawer,
  revealSessionInProjects,
  trackGroupIndex,
} as const;

export type ProjectShellFunctionName = keyof typeof PROJECT_SHELL_FUNCTIONS;

/** The values the first half declared (read by bare name). */
export const PROJECT_SHELL_VALUES = {
  PROJECT_WINDOW_TAB_LABELS,
  PROJECT_WINDOW_TAB_ORDER,
  GIT_STATUS_TTL_MS,
} as const;

/** Every name the first half publishes: the functions, the values, `PROJECT_WINDOW_RUN`, the elements and the header height. */
export const PROJECT_SHELL_GLOBALS: readonly string[] = [...Object.keys(PROJECT_SHELL_FUNCTIONS), ...Object.keys(PROJECT_SHELL_VALUES), 'PROJECT_WINDOW_RUN', 'projectViewer', 'mainEl', 'workingHeaderHeight'];

export function installProjectShell(target: Record<string, unknown> = pageWindow()): void {
  // project-window.js: the window's own constants.
  installProjectWindow(target);
  for (const name of keysOf(PROJECT_SHELL_FUNCTIONS)) {
    target[name] = PROJECT_SHELL_FUNCTIONS[name];
  }
  for (const [name, value] of Object.entries(PROJECT_SHELL_VALUES)) {
    Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
  }
  // The page's two elements, found when read: the islands run before the body is parsed.
  Object.defineProperty(target, 'projectViewer', { get: () => document.getElementById('project-viewer'), configurable: true, enumerable: true });
  Object.defineProperty(target, 'mainEl', { get: () => document.getElementById('main'), configurable: true, enumerable: true });
  Object.defineProperty(target, 'workingHeaderHeight', { get: workingHeaderHeight.get, set: workingHeaderHeight.set, configurable: true, enumerable: true });
}
