// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-page/tabs-install.ts (the second half of legacy projects-view.js's page shell): the
// project's own files, the Plan and Todos tabs, the Settings tab and the Move popover, for the tests that drive a page by
// them (testing/page-names/README.md). planTabState (the Map the page keeps) goes on window as the same object the modules use.
import { editItemInline } from '../../../../src/renderer/views/project-page/InlineEdit';
import { linkedBadge } from '../../../../src/renderer/views/project-page/LinkedBadge';
import { closeProjectPopover, dismissProjectPopover, showMovePopover } from '../../../../src/renderer/views/project-page/move-popover';
import { buildPhaseRow, buildTodoRow } from '../../../../src/renderer/views/project-page/PlanRows';
import { linksFor, linkedSessions, loadProjectPlan, phasePrompt, planSignature, planState, planTabState, todoPrompt } from '../../../../src/renderer/views/project-page/plan-model';
import { reloadPlanAndRender, renderPhasesBody, renderPlanBody, renderPlanTab, renderTodosBody } from '../../../../src/renderer/views/project-page/plan-tab';
import { appendTodo, fileContent, fileKey, loadProjectFiles } from '../../../../src/renderer/views/project-page/project-files';
import { buildCwdField, buildTrackSettingsRow, chooseProjectIcon, flashSaved, renderSettings, saveProjectIcon, shortPathLabel, showSavedFlash } from '../../../../src/renderer/views/project-page/settings';
import { showStartItemMenu, startItemRows } from '../../../../src/renderer/views/project-page/start-menu';
import { pageWindow } from '../../publish';
import { keysOf } from '../../../must';

type CwdProps = Parameters<typeof buildCwdField>[0];

type ClassicCwdArgs = [project: CwdProps['project'], current: CwdProps['current'], firstOptionLabel: string, extraOptions: CwdProps['extraOptions'], onChange: CwdProps['onChange']];

/** buildCwdField by its classic parameters. */
const classicCwdField = (...[project, current, firstOptionLabel, extraOptions, onChange]: ClassicCwdArgs): HTMLElement => buildCwdField({ project, current, firstOptionLabel, extraOptions, onChange });

/** The functions the second half defined, by their global names. */
export const PROJECT_TABS_FUNCTIONS = {
  // The project's own files.
  fileKey,
  fileContent,
  loadProjectFiles,
  editItemInline,
  appendTodo,
  // Plan and Todos tabs.
  planState,
  loadProjectPlan,
  linksFor,
  linkedSessions,
  phasePrompt,
  todoPrompt,
  startItemRows,
  showStartItemMenu,
  linkedBadge,
  planSignature,
  renderPlanTab,
  renderPlanBody,
  renderPhasesBody,
  renderTodosBody,
  buildPhaseRow,
  buildTodoRow,
  reloadPlanAndRender,
  // Settings.
  chooseProjectIcon,
  saveProjectIcon,
  renderSettings,
  flashSaved,
  showSavedFlash,
  shortPathLabel,
  buildTrackSettingsRow,
  buildCwdField: classicCwdField,
  // The Move popover.
  closeProjectPopover,
  dismissProjectPopover,
  showMovePopover,
} as const;

export type ProjectTabsFunctionName = keyof typeof PROJECT_TABS_FUNCTIONS;

/** The Map the second half declared (read by bare name). */
export const PROJECT_TABS_VALUES = { planTabState } as const;

/** Every name the second half publishes: the functions and the Map. */
export const PROJECT_TABS_GLOBALS: readonly string[] = [...Object.keys(PROJECT_TABS_FUNCTIONS), ...Object.keys(PROJECT_TABS_VALUES)];

export function installProjectTabs(target: Record<string, unknown> = pageWindow()): void {
  for (const name of keysOf(PROJECT_TABS_FUNCTIONS)) {
    target[name] = PROJECT_TABS_FUNCTIONS[name];
  }
  for (const [name, value] of Object.entries(PROJECT_TABS_VALUES)) {
    Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
  }
}
