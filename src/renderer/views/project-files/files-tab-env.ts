// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab (files-tab.tsx) reads of the rest of the page: the one place that imports the page for it.
// `filesEnv` is where a test that runs the tab outside the page points the tab's modules at its own stand-ins;
// app/wire/project-page.ts gives it to them (bindFilesTabEnv).
import { EditorTabs } from '../viewer/editor-tabs';
import { ViewerPanel, flushViewerDrafts } from '../viewer/viewer-panel';
import { filesRootFor, filesRoots, parentRelative, relativeIn } from '../files-common/paths';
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

/** Give the tab's modules their page: `filesEnv`, and the tree's menu and keys. */
export function bindFilesTabEnv(): void {
  bindFilesEnv(filesEnv);
  bindTreeRows({ menu: showRowMenu, key: onExplorerKey });
}
