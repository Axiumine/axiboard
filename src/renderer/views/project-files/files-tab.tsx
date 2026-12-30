// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// files-tab — the Files tab of a project page (was project-files-view.js).
//
// One tab for the project folder and one for each attached folder, each an
// explorer: a tree beside an editor, with the actions a code editor's
// explorer has (new file and folder, cut / copy / paste, duplicate, rename,
// delete, compare, open to the side, open with, the Timeline of a file from
// git, and adding a file to a chat). The editor belongs to the page, not to a
// tab: switching tabs changes the tree and leaves the open file where it is.
//
// This module is the tab as the rest of the page sees it: its exports. What the
// tab's modules read of the page is `filesEnv` (files-tab-env.ts). The modules:
//   files-view.tsx        the tab and its header          files-editors.ts   the editors' tabs, saving
//   files-tree.tsx        the tree (rows: files-rows)     files-side.ts      Open to the Side
//   files-menu.ts         the menus                       files-diff.tsx     the diff view
//   files-keys.ts         the shortcuts                   files-timeline.tsx the Timeline
//   files-actions.ts      the file actions                files-chat.ts      adding a file to a chat
//   files-follow.ts       following a file action         files-reveal.ts    Reveal in Explorer View
//   files-window-view.ts  the view in the project's window
// The menu and the prompt come from ui/, the path helpers of the file actions from views/viewer.
import { FICONS } from '../files-common/icons';
import { filesKeyHint } from '../files-common/keys';
import { timelineAgo } from '../files-common/format';
import { OPEN_WITH_RECENT_KEY, recentOpenWithApps, rememberOpenWithApp } from '../files-common/open-with';
import type { OpenWithApp } from '../files-common/open-with';
import { chatMentionFor } from '../files-common/chat';
import { entryNameOf, filesRootFor, filesRoots, parentRelative, relativeIn } from '../files-common/paths';
import type { FilesProject, FilesRoot, FolderRef } from '../files-common/paths';
import type { FilesEnv } from './files-env';
import { onExplorerKey } from './files-keys';
import type { DirEntry, FilesState, FilesUi, ProjectEditor } from './files-tab-state';

export { FICONS, filesKeyHint, timelineAgo, recentOpenWithApps, rememberOpenWithApp, chatMentionFor, entryNameOf, filesRootFor, filesRoots, parentRelative, relativeIn };
export type { FilesProject, FilesRoot, FolderRef, OpenWithApp };
export type { DirEntry, FilesEnv, FilesState, FilesUi, ProjectEditor };
export { applyProjectFileAction } from './files-follow';
export { compareProjectFiles, explorerClip, explorerDuplicate, explorerManage, explorerNewEntry, explorerPaste, explorerResult, explorerTrashPicked, openWithApp, openWithDefaultApp } from './files-actions';
export { addFileToChat, addFileToNewChat, chatMenuItems, chatPrefills, prefillChatWhenReady, runningChatsOf, sendChatPrefill } from './files-chat';
export { closeDiffView, showDiffView } from './files-diff';
export { PROJECT_OWN_FILES, allProjectEditors, ensureProjectEditor, followProjectEditorTab, isBriefFile, loadProjectEditorTab, openFileInProjectEditor, openProjectEditorLocation, projectEditorStorageKey, readForEditor, saveProjectEditorFile, showProjectEditorTab } from './files-editors';
export { explorerMenuItems, explorerSelectionItems, openWithItems } from './files-menu';
export { projectTreeReveal, revealInProjectTree } from './files-reveal';
export { markSelectedRow, refreshPickedCount, refreshPicks, setFilePicked } from './files-rows';
export { closeSideEditor, ensureSideEditor, openFileToSide, openSideEditorLink } from './files-side';
export { FILES_HIDDEN, currentFilesRoot, filesState, filesUi, getFilesClipboard, inProjectWindow, projectEditors, setFilesClipboard } from './files-store';
export { gitGraphFolderFor, loadTimeline, openTimeline, openTimelineChange, openTimelineVersion, renderTimeline, showCommitInGitGraph, timelineMenuItems } from './files-timeline';
export { FILES_LIST_TTL_MS, listProjectDir, renderFileTree, rerenderFilesTree } from './files-tree';
export { FILES_SIDE_VIEWS, FILES_TREE_MIN_WIDTH, bindFilesDivider, explorerHeadHandlers, filesHeadActions, filesHeadHtml, filesRootTabsHtml, filesSideView, renderFilesTab, selectedFolderOf, setFilesSideView } from './files-view';
export { FILES_VIEW_MAX_AGE_MS, bindProjectWindowStorage, drawWithFilesViewFromMain, filesViewKey, leaveFilesViewForWindow, takeFilesViewFromMain } from './files-window-view';
export { onExplorerKey, OPEN_WITH_RECENT_KEY };
