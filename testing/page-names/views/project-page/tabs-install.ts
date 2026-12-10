// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-page/tabs-install.ts (the second half of legacy projects-view.js's page shell): the
// project's own files, the Plan and Todos tabs, the side cards, the Settings tab and the Move popover, for the tests that
// drive a page by them (testing/page-names/README.md). planTabState and recentFilesByProject (the two Maps the page keeps)
// go on window as the same objects the modules use.
import { editItemInline } from '../../../../src/renderer/views/project-page/InlineEdit';
import { linkedBadge } from '../../../../src/renderer/views/project-page/LinkedBadge';
import { closeProjectPopover, dismissProjectPopover, showMovePopover } from '../../../../src/renderer/views/project-page/move-popover';
import { buildPhaseRow, buildTodoRow } from '../../../../src/renderer/views/project-page/PlanRows';
import { linksFor, linkedSessions, loadProjectPlan, phasePrompt, planSignature, planState, planTabState, todoPrompt } from '../../../../src/renderer/views/project-page/plan-model';
import { reloadPlanAndRender, renderPhasesBody, renderPlanBody, renderPlanTab, renderTodosBody } from '../../../../src/renderer/views/project-page/plan-tab';
import { appendTodo, fileContent, fileKey, hasPlanText, loadProjectFiles, openProjectFileInEditor, planKindFor, toggleFileLine } from '../../../../src/renderer/views/project-page/project-files';
import { loadRecentFiles, recentFilesByProject, recentFilesHtml } from '../../../../src/renderer/views/project-page/recent-files';
import { bindAddedFilesCard, bindRecentFilesCard, renderSideCards } from '../../../../src/renderer/views/project-page/side-cards';
import { buildCwdField, buildTrackSettingsRow, chooseProjectIcon, flashSaved, renderSettings, saveProjectIcon, shortPathLabel, showSavedFlash } from '../../../../src/renderer/views/project-page/settings';
import { showStartItemMenu, startItemRows } from '../../../../src/renderer/views/project-page/start-menu';


/** The functions the second half defined, by their global names. */
export const PROJECT_TABS_FUNCTIONS = {
  // The project's own files.
  fileKey, fileContent, loadProjectFiles, planKindFor, editItemInline, toggleFileLine, appendTodo, openProjectFileInEditor,
  // Plan and Todos tabs.
  planState, loadProjectPlan, linksFor, linkedSessions, phasePrompt, todoPrompt, startItemRows, showStartItemMenu, linkedBadge,
  planSignature, renderPlanTab, renderPlanBody, renderPhasesBody, renderTodosBody, buildPhaseRow, buildTodoRow, reloadPlanAndRender,
  // Side cards.
  hasPlanText, bindAddedFilesCard, loadRecentFiles, recentFilesHtml, bindRecentFilesCard, renderSideCards,
  // Settings.
  chooseProjectIcon, saveProjectIcon, renderSettings, flashSaved, showSavedFlash, shortPathLabel, buildTrackSettingsRow, buildCwdField,
  // The Move popover.
  closeProjectPopover, dismissProjectPopover, showMovePopover,
} as const;

export type ProjectTabsFunctionName = keyof typeof PROJECT_TABS_FUNCTIONS;

/** The Maps the second half declared (read by bare name). */
export const PROJECT_TABS_VALUES = { planTabState, recentFilesByProject } as const;

/** Every name the second half publishes: the functions and the two Maps. */
export const PROJECT_TABS_GLOBALS: readonly string[] = [
  ...Object.keys(PROJECT_TABS_FUNCTIONS),
  ...Object.keys(PROJECT_TABS_VALUES),
];

export function installProjectTabs(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  for (const name of Object.keys(PROJECT_TABS_FUNCTIONS) as ProjectTabsFunctionName[]) {
    target[name] = PROJECT_TABS_FUNCTIONS[name];
  }
  for (const [name, value] of Object.entries(PROJECT_TABS_VALUES)) {
    Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
  }
}
