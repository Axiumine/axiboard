// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test double (R23e) of src/renderer/views/project-page/tabs-calls.ts as it was before R23: the page's
// functions and state looked up on window by their names when used, so the classic test bundles
// (testing/forward-globals.js REPLACED) and their stubs on window keep working; the real module
// imports them now.
// The second half's calls to its own published functions. They are page globals
// (installProjectTabs publishes them), and a script or a test may replace one, so a call goes to
// the global as it is when the call is made, as the classic script's bare call did, and to this
// half's own function only when the page has none (a test that loads one module). The thunks keep
// the modules' import cycle harmless.
function viaGlobal<F extends (...args: never[]) => unknown>(name: string, fallback: () => F): F {
  return ((...args: Parameters<F>): unknown => {
    const page = (window as unknown as Record<string, unknown>)[name];
    return (typeof page === 'function' ? (page as F) : fallback())(...args);
  }) as F;
}
import * as files from '../../src/renderer/views/project-page/project-files';
import * as planModel from '../../src/renderer/views/project-page/plan-model';
import * as planTab from '../../src/renderer/views/project-page/plan-tab';
import * as inline from '../../src/renderer/views/project-page/InlineEdit';
import * as startMenu from '../../src/renderer/views/project-page/start-menu';
import * as recent from '../../src/renderer/views/project-page/recent-files';
import * as sideCards from '../../src/renderer/views/project-page/side-cards';
import * as settings from '../../src/renderer/views/project-page/settings';
import * as movePopover from '../../src/renderer/views/project-page/move-popover';

export const own = {
  // project-files.ts
  fileKey: viaGlobal<typeof files.fileKey>('fileKey', () => files.fileKey),
  fileContent: viaGlobal<typeof files.fileContent>('fileContent', () => files.fileContent),
  loadProjectFiles: viaGlobal<typeof files.loadProjectFiles>('loadProjectFiles', () => files.loadProjectFiles),
  toggleFileLine: viaGlobal<typeof files.toggleFileLine>('toggleFileLine', () => files.toggleFileLine),
  appendTodo: viaGlobal<typeof files.appendTodo>('appendTodo', () => files.appendTodo),
  hasPlanText: viaGlobal<typeof files.hasPlanText>('hasPlanText', () => files.hasPlanText),
  planKindFor: viaGlobal<typeof files.planKindFor>('planKindFor', () => files.planKindFor),
  openProjectFileInEditor: viaGlobal<typeof files.openProjectFileInEditor>('openProjectFileInEditor', () => files.openProjectFileInEditor),
  // plan-model.ts
  planState: viaGlobal<typeof planModel.planState>('planState', () => planModel.planState),
  loadProjectPlan: viaGlobal<typeof planModel.loadProjectPlan>('loadProjectPlan', () => planModel.loadProjectPlan),
  linksFor: viaGlobal<typeof planModel.linksFor>('linksFor', () => planModel.linksFor),
  linkedSessions: viaGlobal<typeof planModel.linkedSessions>('linkedSessions', () => planModel.linkedSessions),
  phasePrompt: viaGlobal<typeof planModel.phasePrompt>('phasePrompt', () => planModel.phasePrompt),
  todoPrompt: viaGlobal<typeof planModel.todoPrompt>('todoPrompt', () => planModel.todoPrompt),
  planSignature: viaGlobal<typeof planModel.planSignature>('planSignature', () => planModel.planSignature),
  // plan-tab.tsx
  renderPlanBody: viaGlobal<typeof planTab.renderPlanBody>('renderPlanBody', () => planTab.renderPlanBody),
  renderTodosBody: viaGlobal<typeof planTab.renderTodosBody>('renderTodosBody', () => planTab.renderTodosBody),
  reloadPlanAndRender: viaGlobal<typeof planTab.reloadPlanAndRender>('reloadPlanAndRender', () => planTab.reloadPlanAndRender),
  // InlineEdit.tsx
  editItemInline: viaGlobal<typeof inline.editItemInline>('editItemInline', () => inline.editItemInline),
  // start-menu.ts
  startItemRows: viaGlobal<typeof startMenu.startItemRows>('startItemRows', () => startMenu.startItemRows),
  showStartItemMenu: viaGlobal<typeof startMenu.showStartItemMenu>('showStartItemMenu', () => startMenu.showStartItemMenu),
  // recent-files.ts
  loadRecentFiles: viaGlobal<typeof recent.loadRecentFiles>('loadRecentFiles', () => recent.loadRecentFiles),
  recentFilesHtml: viaGlobal<typeof recent.recentFilesHtml>('recentFilesHtml', () => recent.recentFilesHtml),
  // side-cards.tsx
  renderSideCards: viaGlobal<typeof sideCards.renderSideCards>('renderSideCards', () => sideCards.renderSideCards),
  // settings.tsx
  saveProjectIcon: viaGlobal<typeof settings.saveProjectIcon>('saveProjectIcon', () => settings.saveProjectIcon),
  chooseProjectIcon: viaGlobal<typeof settings.chooseProjectIcon>('chooseProjectIcon', () => settings.chooseProjectIcon),
  flashSaved: viaGlobal<typeof settings.flashSaved>('flashSaved', () => settings.flashSaved),
  showSavedFlash: viaGlobal<typeof settings.showSavedFlash>('showSavedFlash', () => settings.showSavedFlash),
  shortPathLabel: viaGlobal<typeof settings.shortPathLabel>('shortPathLabel', () => settings.shortPathLabel),
  // move-popover.ts
  closeProjectPopover: viaGlobal<typeof movePopover.closeProjectPopover>('closeProjectPopover', () => movePopover.closeProjectPopover),
} as const;
