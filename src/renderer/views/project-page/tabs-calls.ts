// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second half's calls to its own functions. They were page globals a script or a test could
// replace, reached by the classic script's bare calls; now each goes through `lazy` (lazy.ts): the
// module's function, looked up when the call is made. Those modules import this one, so it is given
// them (app/wire/project-page.ts). (The tests' worlds still publish them by name:
// testing/page-names/views/project-page.)
import { lazy } from './lazy';
import { tabsCallModules as mods } from './page-seams';
import type * as Files from './project-files';
import type * as PlanModel from './plan-model';
import type * as PlanTab from './plan-tab';
import type * as Inline from './InlineEdit';
import type * as StartMenu from './start-menu';
import type * as Settings from './settings';
import type * as MovePopover from './move-popover';

export const own = {
  // project-files.ts
  fileKey: lazy<typeof Files.fileKey>(() => mods.files.fileKey),
  loadProjectFiles: lazy<typeof Files.loadProjectFiles>(() => mods.files.loadProjectFiles),
  appendTodo: lazy<typeof Files.appendTodo>(() => mods.files.appendTodo),
  rememberPlanFiles: lazy<typeof Files.rememberPlanFiles>(() => mods.files.rememberPlanFiles),
  // plan-model.ts
  planState: lazy<typeof PlanModel.planState>(() => mods.planModel.planState),
  loadProjectPlan: lazy<typeof PlanModel.loadProjectPlan>(() => mods.planModel.loadProjectPlan),
  linksFor: lazy<typeof PlanModel.linksFor>(() => mods.planModel.linksFor),
  linkedSessions: lazy<typeof PlanModel.linkedSessions>(() => mods.planModel.linkedSessions),
  phasePrompt: lazy<typeof PlanModel.phasePrompt>(() => mods.planModel.phasePrompt),
  todoPrompt: lazy<typeof PlanModel.todoPrompt>(() => mods.planModel.todoPrompt),
  planSignature: lazy<typeof PlanModel.planSignature>(() => mods.planModel.planSignature),
  // plan-tab.tsx
  renderPlanBody: lazy<typeof PlanTab.renderPlanBody>(() => mods.planTab.renderPlanBody),
  renderTodosBody: lazy<typeof PlanTab.renderTodosBody>(() => mods.planTab.renderTodosBody),
  reloadPlanAndRender: lazy<typeof PlanTab.reloadPlanAndRender>(() => mods.planTab.reloadPlanAndRender),
  // InlineEdit.tsx
  editItemInline: lazy<typeof Inline.editItemInline>(() => mods.inline.editItemInline),
  // start-menu.ts
  startItemRows: lazy<typeof StartMenu.startItemRows>(() => mods.startMenu.startItemRows),
  showStartItemMenu: lazy<typeof StartMenu.showStartItemMenu>(() => mods.startMenu.showStartItemMenu),
  // settings.tsx
  saveProjectIcon: lazy<typeof Settings.saveProjectIcon>(() => mods.settings.saveProjectIcon),
  chooseProjectIcon: lazy<typeof Settings.chooseProjectIcon>(() => mods.settings.chooseProjectIcon),
  flashSaved: lazy<typeof Settings.flashSaved>(() => mods.settings.flashSaved),
  showSavedFlash: lazy<typeof Settings.showSavedFlash>(() => mods.settings.showSavedFlash),
  shortPathLabel: lazy<typeof Settings.shortPathLabel>(() => mods.settings.shortPathLabel),
  // move-popover.ts
  closeProjectPopover: lazy<typeof MovePopover.closeProjectPopover>(() => mods.movePopover.closeProjectPopover),
} as const;
