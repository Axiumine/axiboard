// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-files/island.ts (legacy project-files-view.js, now files-tab.ts): every top-level
// function of the old file, and the constants and tables other files read (FICONS, FILES_LIST_TTL_MS, projectEditors...);
// its `let`s are accessors (filesClipboard). For the tests that drive a page by them (testing/page-names/README.md).
import * as tab from '../../../../src/renderer/views/project-files/files-tab';

/** Every top-level function project-files-view.js declared, under its old global name. */
export const PROJECT_FILES_TAB_GLOBALS = [
  'filesKeyHint',
  'filesRoots',
  'filesUi',
  'currentFilesRoot',
  'filesState',
  'filesRootFor',
  'relativeIn',
  'parentRelative',
  'entryNameOf',
  'inProjectWindow',
  'projectEditorStorageKey',
  'ensureProjectEditor',
  'allProjectEditors',
  'followProjectEditorTab',
  'loadProjectEditorTab',
  'showProjectEditorTab',
  'ensureSideEditor',
  'closeSideEditor',
  'isBriefFile',
  'saveProjectEditorFile',
  'markSelectedRow',
  'readForEditor',
  'openFileInProjectEditor',
  'openProjectEditorLocation',
  'openSideEditorLink',
  'openFileToSide',
  'showDiffView',
  'closeDiffView',
  'projectTreeReveal',
  'revealInProjectTree',
  'filesViewKey',
  'leaveFilesViewForWindow',
  'takeFilesViewFromMain',
  'drawWithFilesViewFromMain',
  'listProjectDir',
  'applyProjectFileAction',
  'rerenderFilesTree',
  'renderFileTree',
  'setFilePicked',
  'refreshPicks',
  'refreshPickedCount',
  'explorerSelectionItems',
  'explorerTrashPicked',
  'onExplorerKey',
  'explorerResult',
  'explorerManage',
  'explorerNewEntry',
  'explorerClip',
  'explorerPaste',
  'explorerDuplicate',
  'compareProjectFiles',
  'recentOpenWithApps',
  'rememberOpenWithApp',
  'openWithApp',
  'openWithDefaultApp',
  'openWithItems',
  'runningChatsOf',
  'chatMentionFor',
  'addFileToChat',
  'prefillChatWhenReady',
  'sendChatPrefill',
  'addFileToNewChat',
  'chatMenuItems',
  'explorerMenuItems',
  'timelineAgo',
  'openTimeline',
  'loadTimeline',
  'renderTimeline',
  'openTimelineChange',
  'openTimelineVersion',
  'gitGraphFolderFor',
  'showCommitInGitGraph',
  'timelineMenuItems',
  'bindFilesDivider',
  'filesRootTabsHtml',
  'filesSideView',
  'filesHeadActions',
  'filesHeadHtml',
  'setFilesSideView',
  'renderFilesTab',
  'explorerHeadHandlers',
  'selectedFolderOf',
] as const;

/** The consts and tables the old file declared (window values, read by bare name). */
export const PROJECT_FILES_TAB_VALUES = ['FICONS', 'FILES_LIST_TTL_MS', 'FILES_HIDDEN', 'FILES_VIEW_MAX_AGE_MS', 'PROJECT_OWN_FILES', 'FILES_TREE_MIN_WIDTH', 'FILES_SIDE_VIEWS', 'OPEN_WITH_RECENT_KEY', 'projectEditors', 'chatPrefills'] as const;

export function installProjectFilesTab(target: object = window): void {
  for (const name of [...PROJECT_FILES_TAB_GLOBALS, ...PROJECT_FILES_TAB_VALUES]) {
    const held: unknown = Reflect.get(tab, name);
    Reflect.set(target, name, held);
  }
  // The `let` of the classic script, still readable (and assignable) by its bare name.
  Object.defineProperty(target, 'filesClipboard', { configurable: true, enumerable: true, get: tab.getFilesClipboard, set: tab.setFilesClipboard });
}
