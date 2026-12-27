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
// This module is the tab as the rest of the page sees it: its exports, and the
// one place that imports the page. `filesEnv` below is what the tab's modules
// read of it, and where a test that runs the tab outside the page points them
// at its own stand-ins:
//   files-view.tsx        the tab and its header          files-editors.ts   the editors' tabs, saving
//   files-tree.tsx        the tree (rows: files-rows)     files-side.ts      Open to the Side
//   files-menu.ts         the menus                       files-diff.tsx     the diff view
//   files-keys.ts         the shortcuts                   files-timeline.tsx the Timeline
//   files-actions.ts      the file actions                files-chat.ts      adding a file to a chat
//   files-follow.ts       following a file action         files-reveal.ts    Reveal in Explorer View
//   files-window-view.ts  the view in the project's window
// The menu and the prompt come from ui/, the path helpers of the file actions from views/viewer.
import { EditorTabs } from '../viewer/editor-tabs';
import { ViewerPanel, flushViewerDrafts } from '../viewer/viewer-panel';
import { FICONS } from '../files-common/icons';
import { filesKeyHint } from '../files-common/keys';
import { timelineAgo } from '../files-common/format';
import { OPEN_WITH_RECENT_KEY, recentOpenWithApps, rememberOpenWithApp } from '../files-common/open-with';
import type { OpenWithApp } from '../files-common/open-with';
import { chatMentionFor } from '../files-common/chat';
import { entryNameOf, filesRootFor, filesRoots, parentRelative, relativeIn } from '../files-common/paths';
import type { FilesProject, FilesRoot, FolderRef } from '../files-common/paths';
import type { AppSession } from '../../app/shell/state';
import type { PProject, PSession } from '../projects/types';
import { app, sessionWindow } from '../../app/shell/state';
import { sessionEventTime } from '../../app/shell/activity';
import { ICONS, PICONS } from '../../ui/icons';
import { cliIconClass, harnessIcon, harnessLabel, menuClis, shellEscape } from '../../ui/utils';
// The editor's factories, looked up on the editor bundle when called (editor/factories.ts): a value
// import of editor/core would put a second copy of @codemirror in the islands bundle.
import { editor } from '../../editor/factories';
import { fileIconHtml } from '../../ui/file-icons';
import { projectHelpers } from '../projects/helpers-island';
import { pathBasename } from '../projects/helpers';
import { selectProject } from '../projects/drawers-render';
import { withReveal } from '../sidebar/reveal';
import { fileKey } from '../project-page/project-files';
import { renderOverview, renderPlanMeta } from '../project-page/overview-page';
import { showProjectTab } from '../project-page/routing';
import { projectViewerEl, ui as projectsUiOf } from '../project-page/shell-state';
import { projectWindow as projectWindowInfo } from '../project-page/project-window';
import { setProjectGitView } from '../git-workspace/workspace';
import { gitGraphSaveUiPrefs, gitGraphState } from '../git-graph/state';
import { gitGraphFocusPending } from '../git-graph/data';
import { knIsAttached, knOpenFileSymbols } from '../knowledge/links';
import { launchTerminalSession, resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { applyFilesViewFileAction, openFileInWindow } from '../files/files-view';
import { applyBrowserFileAction, canManageBrowserEntry } from '../files/file-panel';
import { filesSearchHeadHandlers, focusFilesSearch, openFilesSearch, renderFilesSearch } from './search';
import { launchNewSession as launchNewSessionChain, openSession as openSessionChain } from '../../app/shell/open-session';
import { bindFileList } from './file-list-events';
import { bindFilesEnv } from './files-env';
import type { FilesEnv } from './files-env';
import { onExplorerKey } from './files-keys';
import { showRowMenu } from './files-menu';
import type { DirEntry, FilesState, FilesUi, ProjectEditor } from './files-tab-state';
import { bindTreeRows } from './files-tree';

/**
 * The tab's calls into the rest of the page, through the modules that define them, looked up when
 * used. A test seam: the tests that run the tab outside the page replace entries
 * (views/project-files/files-tab-world.ts points them at the stand-ins of a world).
 * launchNewSession and openSession are the shell's chains (app/shell/open-session.ts): the project
 * window wraps them there (views/project-page/project-window.ts) to reach the main window.
 * launchTerminalSession and selectProject reveal the main window first when the user just
 * pressed in the detached sidebar (withReveal), as their old page globals did.
 */
export const filesEnv: FilesEnv = {
  get projectsUi() {
    return projectsUiOf();
  },
  get projectViewer() {
    return projectViewerEl();
  },
  get PICONS() {
    return PICONS;
  },
  get ICONS() {
    return ICONS;
  },
  projectWindow: () => projectWindowInfo(),
  sessionWindow: () => sessionWindow(),
  get cachedProjectTreeAll() {
    return app.cachedProjectTreeAll;
  },
  get activePtyIds() {
    return app.activePtyIds;
  },
  get activeTab() {
    return app.activeTab;
  },
  get LAUNCH_CLIS() {
    return menuClis();
  },
  get EditorTabs() {
    return EditorTabs;
  },
  get ViewerPanel() {
    return ViewerPanel;
  },
  selectedProject: () => projectHelpers().selectedProject(),
  findTreeProject: (id) => projectHelpers().findTreeProject(id),
  pathBasename: (path) => pathBasename(path),
  filesRoots: (project) => filesRoots(project),
  filesRootFor: (project, path) => filesRootFor(project, path),
  relativeIn: (root, path) => relativeIn(root, path),
  parentRelative: (rel) => parentRelative(rel),
  bindFileList: (list, actions) => {
    bindFileList(list, actions);
  },
  // A method of FilesEnv may take less than the tab gives it: the callee's own type is written on its parameter.
  fileKey: (project: PProject, name) => fileKey(project, name),
  renderPlanMeta: (project: PProject) => renderPlanMeta(project),
  renderOverview: () => renderOverview(),
  showProjectTab: (project: PProject, tab) => showProjectTab(project, tab),
  selectProject: (id, options) => withReveal('selectProject', selectProject)(id, options),
  setProjectGitView: (project, view) => setProjectGitView(project, view),
  launchTargetFor: (project: PProject) => projectHelpers().launchTargetFor(project),
  projectSessionsAll: (project: PProject) => projectHelpers().projectSessionsAll(project),
  sessionTitle: (session: PSession) => projectHelpers().sessionTitle(session),
  cliIcon: (session: PSession, size) => projectHelpers().cliIcon(session, size),
  sessionEventTime: (session: AppSession) => sessionEventTime(session),
  // The owner's chain, which the project and session windows wrap (wrapOpenSession).
  openSession: (session: AppSession) => openSessionChain(session),
  launchTerminalSession: (target) => withReveal('launchTerminalSession', launchTerminalSession)(target),
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target),
  launchNewSession: (target, options) => launchNewSessionChain(target, options),
  openFileInWindow: (filePath) => {
    void openFileInWindow(filePath);
  },
  shellEscape: (path) => shellEscape(path),
  harnessLabel: (id) => harnessLabel(id),
  harnessIcon: (id, size, cls) => harnessIcon(id, size, cls),
  cliIconClass: (id) => cliIconClass(id),
  fileIconHtml: (name, options) => fileIconHtml(name, options),
  flushViewerDrafts: () => flushViewerDrafts(),
  knIsAttached: (project: PProject, root) => knIsAttached(project, root),
  knOpenFileSymbols: (project: PProject, root, rel) => knOpenFileSymbols(project, root, rel),
  gitGraphState: (projectId) => gitGraphState(projectId),
  gitGraphSaveUiPrefs: (projectId, state) => gitGraphSaveUiPrefs(projectId, state),
  gitGraphFocusPending: (project: PProject, state, body) => gitGraphFocusPending(project, state, body),
  createUnifiedMergeViewer: (...args) => editor.createUnifiedMergeViewer(...args),
  createReadOnlyViewer: (host, content, filename) => editor.createReadOnlyViewer(host, content, filename),
  applyFilesViewFileAction: (change) => applyFilesViewFileAction(change),
  applyBrowserFileAction: (change) => applyBrowserFileAction(change),
  canManageBrowserEntry: (root, rel) => canManageBrowserEntry(root, rel),
  openFilesSearch: (project, options) => openFilesSearch(project, options),
  focusFilesSearch: (body) => focusFilesSearch(body),
  filesSearchHeadHandlers: (project, root, body) => filesSearchHeadHandlers(project, root, body),
  renderFilesSearch: (project, root, element) => renderFilesSearch(project, root, element),
};
bindFilesEnv(filesEnv);
bindTreeRows({ menu: showRowMenu, key: onExplorerKey });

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
