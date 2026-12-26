// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second half's calls to its own functions. They were page globals a script or a test could
// replace, reached by the classic script's bare calls; now each goes through `lazy` (lazy.ts): the
// module's function, looked up when the call is made. The thunks keep the modules' import cycle
// harmless. (The tests' worlds still publish them by name: testing/page-names/views/project-page.)
import { lazy } from './lazy';
import * as files from './project-files';
import * as planModel from './plan-model';
import * as planTab from './plan-tab';
import * as inline from './InlineEdit';
import * as startMenu from './start-menu';
import * as settings from './settings';
import * as movePopover from './move-popover';

export const own = {
  // project-files.ts
  fileKey: lazy<typeof files.fileKey>(() => files.fileKey),
  loadProjectFiles: lazy<typeof files.loadProjectFiles>(() => files.loadProjectFiles),
  appendTodo: lazy<typeof files.appendTodo>(() => files.appendTodo),
  // plan-model.ts
  planState: lazy<typeof planModel.planState>(() => planModel.planState),
  loadProjectPlan: lazy<typeof planModel.loadProjectPlan>(() => planModel.loadProjectPlan),
  linksFor: lazy<typeof planModel.linksFor>(() => planModel.linksFor),
  linkedSessions: lazy<typeof planModel.linkedSessions>(() => planModel.linkedSessions),
  phasePrompt: lazy<typeof planModel.phasePrompt>(() => planModel.phasePrompt),
  todoPrompt: lazy<typeof planModel.todoPrompt>(() => planModel.todoPrompt),
  planSignature: lazy<typeof planModel.planSignature>(() => planModel.planSignature),
  // plan-tab.tsx
  renderPlanBody: lazy<typeof planTab.renderPlanBody>(() => planTab.renderPlanBody),
  renderTodosBody: lazy<typeof planTab.renderTodosBody>(() => planTab.renderTodosBody),
  reloadPlanAndRender: lazy<typeof planTab.reloadPlanAndRender>(() => planTab.reloadPlanAndRender),
  // InlineEdit.tsx
  editItemInline: lazy<typeof inline.editItemInline>(() => inline.editItemInline),
  // start-menu.ts
  startItemRows: lazy<typeof startMenu.startItemRows>(() => startMenu.startItemRows),
  showStartItemMenu: lazy<typeof startMenu.showStartItemMenu>(() => startMenu.showStartItemMenu),
  // settings.tsx
  saveProjectIcon: lazy<typeof settings.saveProjectIcon>(() => settings.saveProjectIcon),
  chooseProjectIcon: lazy<typeof settings.chooseProjectIcon>(() => settings.chooseProjectIcon),
  flashSaved: lazy<typeof settings.flashSaved>(() => settings.flashSaved),
  showSavedFlash: lazy<typeof settings.showSavedFlash>(() => settings.showSavedFlash),
  shortPathLabel: lazy<typeof settings.shortPathLabel>(() => settings.shortPathLabel),
  // move-popover.ts
  closeProjectPopover: lazy<typeof movePopover.closeProjectPopover>(() => movePopover.closeProjectPopover),
} as const;
