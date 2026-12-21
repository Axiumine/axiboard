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
// Each project's editor holds every file opened in it, each in a tab of its own
// (editor-tabs.ts). Its DOM moves between renders rather than being rebuilt, so
// the re-render every projects-changed event triggers does not reload a file
// underneath the cursor. The side editor and a diff view are kept the same way.
// Saving CLAUDE.md or AGENTS.md of the project folder goes through
// save-project-brief, which writes both files and every worktree's bridge copy.
//
// Depends on the rest of the page through imports (the project helpers, the app shell's state,
// the page and the Git graph, the viewer, the dialogs, the Search view and the editor); `filesEnv`
// below is where a test that runs the tab outside the page points them at its own stand-ins.
// The menu and the prompt come from ui/, the path helpers of the file actions from views/viewer.
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/context-menu';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { EditorTabs, editorProjectName, editorProjectRoot, editorRelativePath } from '../viewer/editor-tabs';
import type { EditorTab, EditorTabs as EditorTabsClass } from '../viewer/editor-tabs';
import { openUnsupportedFile, projectEntryPath, remapFileActionPath, remapFileActionRelative } from '../viewer/file-actions';
import type { FileActionChange } from '../viewer/file-actions';
import { ViewerPanel, flushViewerDrafts } from '../viewer/viewer-panel';
import type { ViewerPanel as ViewerPanelClass, ViewerPanelOptions } from '../viewer/viewer-panel';
import * as FileSelection from '../../../../shared/src/file-selection';
import { FICONS, goToFileIcon } from '../files-common/icons';
import { filesKeyHint, isMacPlatform } from '../files-common/keys';
import { timelineAgo } from '../files-common/format';
import { OPEN_WITH_RECENT_KEY, recentOpenWithApps, rememberOpenWithApp } from '../files-common/open-with';
import type { OpenWithApp } from '../files-common/open-with';
import { chatMentionFor } from '../files-common/chat';
import { entryNameOf, filesRootFor, filesRoots, parentRelative, relativeIn } from '../files-common/paths';
import type { FilesProject, FilesRoot, FolderRef } from '../files-common/paths';
export { FICONS, filesKeyHint, timelineAgo, recentOpenWithApps, rememberOpenWithApp, chatMentionFor, entryNameOf, filesRootFor, filesRoots, parentRelative, relativeIn };
export type { FilesProject, FilesRoot, FolderRef, OpenWithApp };
import type { MouseEvent as ReactMouseEvent } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { DiffShell, EditorMessage, FileRows, FilesTabView, Note, TimelineView, filesHeadMarkup, rootTabsMarkup } from './FilesParts';
import type { FileRowView, FilesHeadProps, RootTab, TimelineRowView } from './FilesParts';
import { alertOnTarget } from '../../ui/overlay-target';
import { activeElementInPage, queryInPage } from '../sidebar/owner-document';
import { app, sessionWindow } from '../../app/shell/state';
import { sessionEventTime } from '../../app/shell/activity';
import { ICONS, PICONS } from '../../ui/icons';
import { LAUNCH_CLIS, cliIconClass, harnessIcon, harnessLabel, shellEscape } from '../../ui/utils';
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
import { saveRefused, saveWritten } from '../viewer/save-answer';
import type { PanelSaved, SaveAnswer } from '../viewer/save-answer';
import { goToFile } from './go-to-file';
import { filesSearchHeadHandlers, focusFilesSearch, openFilesSearch, renderFilesSearch, type SearchOptions } from './search';
import { launchNewSession as launchNewSessionChain, openSession as openSessionChain } from '../../app/shell/open-session';

// --- What the tab reads of the rest of the page ---

interface SessionRow { sessionId: string; runtime?: string; projectPath?: string; type?: string; modified?: string }
interface LaunchTarget { projectPath: string }
interface ViewLike { destroy?: () => void }
interface GitGraphState {
  selectedRepos?: unknown; selectedRepo?: string; selectedHash?: string | null; detailsData?: unknown; repositories?: unknown;
  pendingFocusHash?: string; pendingFocusRepo?: string; focusTries?: number; rows?: unknown[];
}

/** What the tab uses of the rest of the page; `filesEnv` has the imports, a test's world replaces entries. */
export interface FilesEnv {
  readonly projectsUi: { filesByProject?: Record<string, FilesUi>; files: Map<string, { content: string; at: number }> };
  readonly projectViewer: HTMLElement | null | undefined;
  readonly PICONS: Record<string, (size?: number) => string>;
  readonly ICONS: Record<string, (size?: number) => string>;
  /** The project window's info; null in the main window (and in a session window). */
  projectWindow(): { projectId: string; tab?: string } | null | undefined;
  sessionWindow(): unknown;
  readonly cachedProjectTreeAll: { projects?: { id: string }[] } | null | undefined;
  readonly activePtyIds: Set<string> | undefined;
  readonly activeTab: string;
  readonly LAUNCH_CLIS: readonly string[];
  readonly EditorTabs: typeof EditorTabsClass;
  readonly ViewerPanel: typeof ViewerPanelClass;
  selectedProject(): FilesProject | null | undefined;
  findTreeProject(id: string | undefined | null): FilesProject | null | undefined;
  pathBasename(path: string): string;
  fileKey(project: FilesProject, name: string): string;
  renderPlanMeta(project: FilesProject): void;
  renderOverview(): void;
  showProjectTab(project: FilesProject, tab: string): void;
  selectProject(id: string, options?: { tab?: string }): void;
  setProjectGitView(project: FilesProject, view: string): void;
  launchTargetFor(project: FilesProject): LaunchTarget;
  projectSessionsAll(project: FilesProject): SessionRow[];
  sessionTitle(session: SessionRow): string;
  cliIcon(session: SessionRow, size?: number): string;
  sessionEventTime(session: SessionRow): number;
  openSession(session: SessionRow): unknown;
  launchTerminalSession(target: LaunchTarget): unknown;
  resolveDefaultSessionOptions(target: LaunchTarget): Promise<Record<string, unknown>>;
  launchNewSession(target: LaunchTarget, options: Record<string, unknown>): Promise<string | undefined>;
  openFileInWindow(filePath: string): void;
  shellEscape(path: string): string;
  harnessLabel(id: string): string;
  harnessIcon(id: string, size?: number, cls?: string): string;
  cliIconClass(id: string): string;
  fileIconHtml(name: string, options?: { dir?: boolean; open?: boolean }): string;
  flushViewerDrafts(): unknown;
  knIsAttached(project: FilesProject, root: string): boolean;
  knOpenFileSymbols(project: FilesProject, root: string, rel: string): void;
  gitGraphState(projectId: string): GitGraphState;
  gitGraphSaveUiPrefs(projectId: string, state: GitGraphState): void;
  gitGraphFocusPending(project: FilesProject, state: GitGraphState, body: Element): void;
  createUnifiedMergeViewer(host: HTMLElement, before: string, after: string, filename: string, options: object): ViewLike | null | undefined;
  createReadOnlyViewer(host: HTMLElement, content: string, filename: string): ViewLike | null | undefined;
  applyFilesViewFileAction(change: FileActionChange): unknown;
  applyBrowserFileAction(change: FileActionChange): unknown;
  canManageBrowserEntry(root: string, rel: string): boolean;
  openFilesSearch(project: FilesProject, options: { root: string; include: string; find?: Partial<SearchOptions> }): void;
  focusFilesSearch(body: Element): void;
  filesSearchHeadHandlers(project: FilesProject, root: string, body: HTMLElement): Record<string, () => unknown>;
  renderFilesSearch(project: FilesProject, root: string, element: HTMLElement | null): void;
}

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
  get projectsUi() { return projectsUiOf() as unknown as FilesEnv['projectsUi']; },
  get projectViewer() { return projectViewerEl(); },
  get PICONS() { return PICONS as unknown as FilesEnv['PICONS']; },
  get ICONS() { return ICONS as unknown as FilesEnv['ICONS']; },
  projectWindow: () => projectWindowInfo(),
  sessionWindow: () => sessionWindow(),
  get cachedProjectTreeAll() { return app.cachedProjectTreeAll as unknown as FilesEnv['cachedProjectTreeAll']; },
  get activePtyIds() { return app.activePtyIds; },
  get activeTab() { return app.activeTab; },
  get LAUNCH_CLIS() { return LAUNCH_CLIS; },
  get EditorTabs() { return EditorTabs; },
  get ViewerPanel() { return ViewerPanel; },
  selectedProject: () => projectHelpers().selectedProject() as unknown as FilesProject | null,
  findTreeProject: id => projectHelpers().findTreeProject(id) as unknown as FilesProject | null,
  pathBasename: path => pathBasename(path),
  fileKey: (project, name) => fileKey(project as never, name),
  renderPlanMeta: project => renderPlanMeta(project as never),
  renderOverview: () => renderOverview(),
  showProjectTab: (project, tab) => showProjectTab(project as never, tab),
  selectProject: (id, options) => withReveal('selectProject', selectProject)(id, options),
  setProjectGitView: (project, view) => setProjectGitView(project as never, view),
  launchTargetFor: project => projectHelpers().launchTargetFor(project as never) as unknown as LaunchTarget,
  projectSessionsAll: project => projectHelpers().projectSessionsAll(project as never),
  sessionTitle: session => projectHelpers().sessionTitle(session as never),
  cliIcon: (session, size) => projectHelpers().cliIcon(session as never, size),
  sessionEventTime: session => sessionEventTime(session as never),
  // The owner's chain, which the project and session windows wrap (wrapOpenSession).
  openSession: session => openSessionChain(session as never),
  launchTerminalSession: target => withReveal('launchTerminalSession', launchTerminalSession)(target as never),
  resolveDefaultSessionOptions: target => resolveDefaultSessionOptions(target) as Promise<Record<string, unknown>>,
  launchNewSession: (target, options) => launchNewSessionChain(target as never, options) as Promise<string | undefined>,
  openFileInWindow: filePath => { void openFileInWindow(filePath); },
  shellEscape: path => shellEscape(path),
  harnessLabel: id => harnessLabel(id),
  harnessIcon: (id, size, cls) => harnessIcon(id, size, cls),
  cliIconClass: id => cliIconClass(id),
  fileIconHtml: (name, options) => fileIconHtml(name, options),
  flushViewerDrafts: () => flushViewerDrafts(),
  knIsAttached: (project, root) => knIsAttached(project as never, root),
  knOpenFileSymbols: (project, root, rel) => knOpenFileSymbols(project as never, root, rel),
  gitGraphState: projectId => gitGraphState(projectId) as unknown as GitGraphState,
  gitGraphSaveUiPrefs: (projectId, state) => gitGraphSaveUiPrefs(projectId, state as never),
  gitGraphFocusPending: (project, state, body) => gitGraphFocusPending(project as never, state as never, body as never),
  createUnifiedMergeViewer: (host, before, after, filename, options) => editor.createUnifiedMergeViewer(host as never, before, after, filename, options as never) as unknown as ViewLike,
  createReadOnlyViewer: (host, content, filename) => editor.createReadOnlyViewer(host as never, content, filename) as unknown as ViewLike,
  applyFilesViewFileAction: change => applyFilesViewFileAction(change),
  applyBrowserFileAction: change => applyBrowserFileAction(change as never),
  canManageBrowserEntry: (root, rel) => canManageBrowserEntry(root, rel),
  openFilesSearch: (project, options) => openFilesSearch(project, options),
  focusFilesSearch: body => focusFilesSearch(body as HTMLElement),
  filesSearchHeadHandlers: (project, root, body) => filesSearchHeadHandlers(project, root, body),
  renderFilesSearch: (project, root, element) => renderFilesSearch(project, root, element as never),
};
const env = filesEnv;

// --- Types of what the tab keeps ---

export interface DirEntry { name: string; relativePath: string; type: string; viewable?: boolean }
interface CachedListing { at: number; entries: DirEntry[]; error: string | null }
interface TimelineEntry {
  hash: string | null; shortHash?: string; subject: string; authorName?: string; authorEmail?: string; date?: number; path?: string; oldPath?: string; meta?: string;
}
interface TimelineData { ok?: boolean; repoRoot?: string | null; uncommitted?: boolean; entries?: TimelineEntry[] }
interface Timeline { rel: string; name: string; isDir: boolean; data: TimelineData | null; error: string | null; request: number; loading?: boolean }

/** What a root's tree keeps. */
export interface FilesState {
  root: string;
  expanded: Set<string>;
  selected: string | null;
  cache: Map<string, CachedListing>;
  timeline: Timeline | null;
  selecting: boolean;
  picked: Set<string>;
  visibleRels: string[];
  openRequest?: number;
  renderRequest?: number;
  cacheGeneration?: number;
  /** The Search view's state for the root (project-files-search.js). */
  search?: unknown;
}

export interface FilesUi { root: string; roots: Map<string, FilesState>; view?: string; lastSearch?: unknown }

/** The editor of a project's Files tab. */
export interface ProjectEditor {
  id: string;
  host: HTMLElement;
  tabs: EditorTabsClass;
  readonly panel: ViewerPanelClass | null;
  readonly root: string | null;
  readonly rel: string | null;
  request?: number;
}
interface SideEditor { host: HTMLElement; panel: ViewerPanelClass; projectId: string | null; root: string | null; rel: string | null }
interface DiffView { projectId: string; el: HTMLElement; view: ViewLike | null | undefined }
interface Clip { mode: 'copy' | 'cut'; root: string; rel: string; name: string; isDir: boolean }
interface CompareSource { root: string; rel: string; name: string }
interface ReadResult { ok?: boolean; error?: string; content?: unknown; filePath?: string; code?: string; missing?: boolean; version?: string }
interface ActionResult extends FileActionChange { ok?: boolean; error?: string; cancelled?: boolean; action?: string; relativePath?: string; removed?: string[]; failed?: { rel: string; error: string }[]; changes?: FileActionChange[] }
/** A tab as the Files tab's editor keeps it: its data is where the file came from. */
interface ProjectTab extends EditorTab { data: EditorTab['data'] & { projectId?: string; root?: string | null; rel?: string | null } }
/** A viewer as the tab uses it, beyond what the tabs know of it. */
interface PanelApi { filePath: string; open(title: string, filePath: string, content: unknown, options?: unknown): unknown; goToLocation(line: number, column?: number): void }
interface SaveTarget { projectId: string | null | undefined; root: string | null; rel: string | null; panel: { open(title: string, filePath: string, content: unknown, options?: unknown): unknown } }
interface MenuItemSpec { label?: string; icon?: string; hint?: string; danger?: boolean; disabled?: boolean; sep?: boolean; head?: string; submenu?: MenuItemSpec[] | null; onClick?: () => unknown }

/** The app's menu, given items made here (a null submenu is none, as a missing one). */
function showMenu(items: MenuItemSpec[], at: { x?: number; y?: number; anchor?: Element | null }): void {
  showContextMenu(items as MenuEntry[], at);
}

type Project = FilesProject;

/** The element a React root mounts into, or a viewer is hosted in: bare, with the class the page's CSS knows it by. */
function bareContainer(className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  return element;
}

/** What the editor area says when it has nothing to show: a React root of its own in a bare pane. */
function editorMessage(text: string): HTMLElement {
  const pane = bareContainer('ws-editor-empty');
  mountIsland(pane, <EditorMessage text={text} />, { sync: true });
  return pane;
}

const FILES_LIST_TTL_MS = 10 * 1000;
// Files the brief names and the agent creates on demand; opening one from a
// card creates it so there is something to edit. (The plan, its phases and the
// todos are in Axiboard's database since 1.5: the Plan and Todos tabs edit them.)
const PROJECT_OWN_FILES = ['memory.md'];
// The editor of each project's Files tab, made when first needed: project id ->
// { id, host, tabs, panel, root, rel }; the last three are of the file shown.
const projectEditors = new Map<string, ProjectEditor>();
let projectSideEditor: SideEditor | null = null; // "Open to the Side": { host, panel, projectId, root, rel }
let projectDiffView: DiffView | null = null; // a comparison or a Timeline change shown in place of the editor
let filesClipboard: Clip | null = null; // { mode: 'copy' | 'cut', root, rel, name, isDir }
let filesCompareSource: CompareSource | null = null; // { root, rel, name }

/** The state other files read and (the tests) set, as the lets of the classic script were. */
export function getFilesClipboard(): Clip | null { return filesClipboard; }
export function setFilesClipboard(value: Clip | null): void { filesClipboard = value; }

// --- Roots: the project folder, then every attached folder ---

export function filesUi(project: Project): FilesUi {
  if (!env.projectsUi.filesByProject) env.projectsUi.filesByProject = {};
  let ui = env.projectsUi.filesByProject[project.id];
  if (!ui) ui = env.projectsUi.filesByProject[project.id] = { root: project.root, roots: new Map() };
  return ui;
}

/** The root whose tab is showing; the project folder when its folder was detached. */
export function currentFilesRoot(project: Project): string {
  const ui = filesUi(project);
  // Not overwritten: a folder missing from one refresh comes back with the next.
  return filesRoots(project).some(r => r.path === ui.root) ? ui.root : project.root;
}

// Hidden from the tree, as a code editor's explorer hides them by default.
const FILES_HIDDEN = new Set(['.git', '.svn', '.hg', 'CVS', '.DS_Store', 'Thumbs.db']);

export function filesState(project: Project, root: string = currentFilesRoot(project)): FilesState {
  const ui = filesUi(project);
  let state = ui.roots.get(root);
  if (!state) {
    // `selected` is the file open in the editor; `picked` are the rows ticked
    // after Enable Selection, for Delete N Selected.
    state = { root, expanded: new Set(), selected: null, cache: new Map(), timeline: null, selecting: false, picked: new Set(), visibleRels: [] };
    ui.roots.set(root, state);
  }
  return state;
}





// --- The editors ---

export function inProjectWindow(): boolean {
  return !!env.projectWindow();
}

/** Each project remembers its own open files; its window apart from the main one, whose view it is given. */
export function projectEditorStorageKey(projectId: string, projectWindow: boolean = inProjectWindow()): string {
  return `editorTabs:${projectWindow ? 'project-window' : 'project'}:${projectId}`;
}

export function ensureProjectEditor(projectId: string): ProjectEditor {
  const made = projectEditors.get(projectId);
  if (made) return made;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  const ed = {
    id: projectId, host, tabs: null as unknown as EditorTabsClass,
    get panel(): ViewerPanelClass | null { return (this.tabs.active?.panel as unknown as ViewerPanelClass | null) || null; },
    get root(): string | null { return (this.tabs.active?.data as ProjectTab['data'] | undefined)?.root || null; },
    get rel(): string | null { return (this.tabs.active?.data as ProjectTab['data'] | undefined)?.rel || null; },
  } as ProjectEditor;
  ed.tabs = new env.EditorTabs(host, {
    storageKey: projectEditorStorageKey(projectId),
    createPanel: (element, tab, shared) => new env.ViewerPanel(element, {
      ...(shared as ViewerPanelOptions),
      copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true,
      onSave: (filePath, content, options) => saveProjectEditorFile({ ...tab.data, panel: tab.panel } as unknown as SaveTarget, filePath, content, options),
      // Go to Definition into another file: in a tab of its own.
      openFile: (filePath, at) => openProjectEditorLocation(ed, filePath, at) as unknown as Promise<false | ViewerPanelClass>,
    }),
    // A tab picked cannot be while a diff is up, so this one follows a tab closed by a file action: the diff stays.
    onSelect: (tab) => showProjectEditorTab(ed, tab as ProjectTab, { keepDiff: true }),
    projectName: (tab) => env.findTreeProject((tab.data as ProjectTab['data']).projectId)?.name || editorProjectName(tab.path),
    onActivate: (tab) => followProjectEditorTab(ed, tab as ProjectTab | null),
    // A closed file is no longer the one its folder's tree has selected.
    onRemove: ({ data }) => {
      const { projectId: id, root, rel } = data as ProjectTab['data'];
      const project = env.findTreeProject(id);
      const state = project && root ? filesState(project, root) : null;
      if (state && state.selected === rel) state.selected = null;
    },
  });
  projectEditors.set(projectId, ed);
  return ed;
}

/** The editors of every project with files open, of pages not shown since the start too. */
export function allProjectEditors(): ProjectEditor[] {
  const projects = inProjectWindow()
    ? [env.projectWindow()!.projectId]
    : (env.cachedProjectTreeAll?.projects || []).map(p => p.id);
  for (const id of projects) {
    if (localStorage.getItem(projectEditorStorageKey(id))) ensureProjectEditor(id);
  }
  return [...projectEditors.values()];
}

/** The project's tree marks the file of the tab shown. */
export function followProjectEditorTab(ed: ProjectEditor, tab: ProjectTab | null): void {
  const project = env.findTreeProject(ed.id);
  if (!project) return;
  const mine = !!(tab && tab.data.projectId === project.id && tab.data.root);
  if (mine) filesState(project, (tab as ProjectTab).data.root as string).selected = (tab as ProjectTab).data.rel as string;
  if (env.selectedProject()?.id !== project.id) return;
  markSelectedRow(mine && (tab as ProjectTab).data.root === currentFilesRoot(project) ? (tab as ProjectTab).data.rel as string : null);
}

/** Read a tab's file into it. False when it cannot be shown: the tab goes, and says why. */
export async function loadProjectEditorTab(ed: ProjectEditor, tab: ProjectTab): Promise<boolean> {
  const project = env.findTreeProject(tab.data.projectId);
  let result: ReadResult | null | undefined;
  if (project && tab.data.root) {
    result = await readForEditor(project, tab.data.root, tab.data.rel as string);
  } else {
    // A file outside the project's folders, or of a project that is gone.
    try { result = await window.api.readFileForPanel(tab.path) as ReadResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  }
  if (!ed.tabs.tabs.includes(tab)) return false;
  if (tab.loaded) return true;
  if (result?.ok) {
    ed.tabs.fill(tab, result.content, result);
    return true;
  }
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = window.api.getDraft?.(tab.path) as { base?: unknown } | null | undefined;
  if (draft) {
    ed.tabs.fill(tab, draft.base, { missing: true });
    return true;
  }
  ed.tabs.remove(tab);
  alertOnTarget(result?.error || 'Could not open the file.');
  return false;
}

/** A tab picked, or brought back with the page: read when needed, then shown. */
export async function showProjectEditorTab(ed: ProjectEditor, tab: ProjectTab, { keepDiff = false }: { keepDiff?: boolean } = {}): Promise<void> {
  const request = ed.request = (ed.request || 0) + 1;
  if (!tab.loaded && !(await loadProjectEditorTab(ed, tab))) return;
  if (request !== ed.request) return;
  const diff = projectDiffView?.projectId === ed.id;
  // The page may be another project's by now: its editor stays where it is.
  if (env.selectedProject()?.id === ed.id && !(keepDiff && diff)) {
    if (diff) closeDiffView({ restore: false });
    const host = env.projectViewer?.querySelector('#ws-editor');
    if (host && ed.host.parentElement !== host) host.replaceChildren(ed.host);
  }
  ed.tabs.activate(tab);
}

export function ensureSideEditor(): SideEditor {
  if (projectSideEditor) return projectSideEditor;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  const panel = new env.ViewerPanel(host, {
    copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true,
    onSave: (filePath, content, options) => saveProjectEditorFile(projectSideEditor as SideEditor, filePath, content, options),
    onClose: () => closeSideEditor(),
    openLinked: (filePath, at) => openSideEditorLink(projectSideEditor as SideEditor, filePath, at),
  });
  projectSideEditor = { host, panel, projectId: null, root: null, rel: null };
  return projectSideEditor;
}

export function closeSideEditor({ discard = false }: { discard?: boolean } = {}): void {
  const side = projectSideEditor;
  if (!side) return;
  side.panel.destroy({ discard });
  side.projectId = side.root = side.rel = null;
  const pane = env.projectViewer?.querySelector('#ws-editor-side') as HTMLElement | null | undefined;
  if (pane) { pane.replaceChildren(); pane.hidden = true; }
  env.projectViewer?.querySelector('.ws-editor-area')?.classList.remove('has-side');
}

export function isBriefFile(ed: { root: string | null; rel: string | null }, project: Project): boolean {
  return ed.root === project.root && (ed.rel === 'CLAUDE.md' || ed.rel === 'AGENTS.md');
}

export async function saveProjectEditorFile(ed: SaveTarget | null | undefined, filePath: string, content: string, options?: { create?: boolean; expectedVersion?: string }): Promise<PanelSaved> {
  if (!ed) return { ok: false };
  const project = env.findTreeProject(ed.projectId);
  const brief = !!project && isBriefFile(ed, project);
  let result: (SaveAnswer & { content?: unknown }) | null | undefined;
  if (brief) {
    result = await window.api.saveProjectBrief((project as Project).id, content, ...(options?.expectedVersion ? [{ file: ed.rel, version: options.expectedVersion }] : [])) as typeof result;
  } else {
    result = await window.api.saveFileForPanel(filePath, content, options) as typeof result;
  }
  if (!result || result.error || result.ok === false) return saveRefused(result, alertOnTarget, 'Could not save the file.');
  // The brief comes back with its folder block restored when the user had
  // removed it; show what is on disk now.
  if (brief && typeof result.content === 'string' && result.content !== content) {
    ed.panel.open(env.pathBasename(ed.rel as string), filePath, result.content, { fresh: true, ...(result.version && { version: result.version }) });
  }
  const saved = brief && typeof result.content === 'string' ? result.content : content;
  if (project && ed.root === project.root && ed.rel === 'CLAUDE.md') {
    env.projectsUi.files.set(env.fileKey(project, ed.rel as string), { content: saved, at: Date.now() });
    env.renderPlanMeta(project);
  }
  return saveWritten(result);
}

export function markSelectedRow(rel: string | null): void {
  env.projectViewer?.querySelectorAll<HTMLElement>('.ws-files-list').forEach(list => {
    const paint = treePaints.get(list);
    if (!paint) return;
    paint.selected = rel;
    paintTree(list, paint);
  });
}

export async function readForEditor(project: Project, root: string, rel: string): Promise<ReadResult | null | undefined> {
  let result: ReadResult | null | undefined;
  try { result = await window.api.readProjectFile(root, rel) as ReadResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  // The project's own files are not made up front; opening one to write it
  // is the moment it comes into being.
  if (!result?.ok && root === project.root && PROJECT_OWN_FILES.includes(rel)) {
    const created = await window.api.createProjectFile(project.id, rel) as { ok?: boolean } | null | undefined;
    if (created?.ok) {
      try { result = await window.api.readProjectFile(root, rel) as ReadResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
      filesState(project, root).cache.clear();
    }
  }
  return result;
}

export async function openFileInProjectEditor(
  project: Project, rel: string,
  { allowExternal = false, root = currentFilesRoot(project) }: { allowExternal?: boolean; root?: string } = {},
): Promise<void> {
  const state = filesState(project, root);
  state.selected = rel;
  const request = state.openRequest = (state.openRequest || 0) + 1;
  const host = env.projectViewer?.querySelector('#ws-editor') as HTMLElement | null | undefined;
  if (!host) return;
  markSelectedRow(rel);
  const ed = ensureProjectEditor(project.id);
  const shown = ed.request = (ed.request || 0) + 1;
  const filePath = projectEntryPath(root, rel);
  let tab = (ed.tabs.tabs.find(t => (t.data as ProjectTab['data']).root === root && (t.data as ProjectTab['data']).rel === rel) || ed.tabs.find(filePath)) as ProjectTab | null | undefined;
  // Already open: its tab, with whatever is typed in it.
  if (tab?.loaded) {
    closeDiffView({ restore: false });
    host.replaceChildren(ed.host);
    Object.assign(tab.data, { projectId: project.id, root, rel });
    ed.tabs.activate(tab);
    return;
  }
  const result = await readForEditor(project, root, rel);
  if (state.openRequest !== request || ed.request !== shown || !host.isConnected || env.selectedProject()?.id !== project.id) return;
  if (result?.code === 'PREVIEW_UNAVAILABLE') {
    // Restoring the Files tab must never launch another application.
    state.selected = ed.root === root ? ed.rel : null;
    markSelectedRow(state.selected);
    if (ed.tabs.tabs.length) host.replaceChildren(ed.host);
    if (allowExternal) await openUnsupportedFile(result, filePath, root);
    return;
  }
  const path = tab?.path || result?.filePath || filePath;
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = result?.ok ? null : window.api.getDraft?.(path) as { base?: unknown } | null | undefined;
  if (!result?.ok && !draft) {
    const message = result?.error || 'Could not open the file.';
    if (tab) ed.tabs.remove(tab);
    if (ed.tabs.tabs.length) alertOnTarget(message);
    else host.replaceChildren(editorMessage(message));
    return;
  }
  closeDiffView({ restore: false });
  host.replaceChildren(ed.host);
  tab = ed.tabs.add(path, { projectId: project.id, root, rel }) as ProjectTab;
  if (!tab.loaded) ed.tabs.fill(tab, draft ? draft.base : (result as ReadResult).content, draft ? { missing: true } : result);
  ed.tabs.activate(tab);
}

/** Go to Definition into another file: its tab, at { line, column }. Resolves to the tab's viewer. */
export async function openProjectEditorLocation(ed: ProjectEditor, filePath: string, { line, column }: { line?: number; column?: number } = {}): Promise<ViewerPanelClass | null> {
  const project = env.findTreeProject(ed.id);
  const root = project ? filesRootFor(project, filePath) : null;
  const sep = root && root.includes('\\') && !root.includes('/') ? '\\' : '/';
  const data = root ? { projectId: (project as Project).id, root, rel: filePath.slice(root.length + 1).split(sep).join('/') } : {};
  const tab = (ed.tabs.find(filePath) || ed.tabs.add(filePath, data)) as ProjectTab;
  await showProjectEditorTab(ed, tab);
  if (!tab.loaded) return null;
  if (line) (tab.panel as unknown as PanelApi).goToLocation(line, column);
  return tab.panel as unknown as ViewerPanelClass;
}

/** A link in the side editor: a file of its folder opens there, any other in a window of its own. */
export async function openSideEditorLink(side: SideEditor, filePath: string, { line, column }: { line?: number; column?: number } = {}): Promise<void> {
  const project = env.selectedProject();
  const root = side.root;
  const sep = root && root.includes('\\') && !root.includes('/') ? '\\' : '/';
  if (!project || project.id !== side.projectId || !root || !filePath.startsWith(root + sep)) {
    env.openFileInWindow(filePath);
    return;
  }
  await openFileToSide(project, root, filePath.slice(root.length + 1).split(sep).join('/'));
  if (side.panel.filePath === filePath && line) side.panel.goToLocation(line, column);
}

/** "Open to the Side": the file in a second editor beside the first. */
export async function openFileToSide(project: Project, root: string, rel: string): Promise<void> {
  const area = env.projectViewer?.querySelector('.ws-editor-area');
  const pane = env.projectViewer?.querySelector('#ws-editor-side') as HTMLElement | null | undefined;
  if (!area || !pane) return;
  const side = ensureSideEditor();
  const filePath = projectEntryPath(root, rel);
  if (!(side.projectId === project.id && side.root === root && side.rel === rel && side.panel.filePath === filePath)) {
    if (side.panel.filePath && !(await side.panel.confirmLeave())) return;
    const result = await readForEditor(project, root, rel);
    if (result?.code === 'PREVIEW_UNAVAILABLE') { await openUnsupportedFile(result, filePath, root); return; }
    if (!result?.ok) { alertOnTarget(result?.error || 'Could not open the file.'); return; }
    side.projectId = project.id;
    side.root = root;
    side.rel = rel;
    side.panel.open(env.pathBasename(rel), result.filePath || filePath, result.content as string, result);
  }
  pane.hidden = false;
  pane.replaceChildren(side.host);
  area.classList.add('has-side');
}

/** A read-only diff in place of the editor, with a bar to close it. */
export function showDiffView(
  project: Project,
  { title, detail = '', oldContent, newContent, filename }: { title: string; detail?: string; oldContent: string; newContent: string; filename: string },
): void {
  const host = env.projectViewer?.querySelector('#ws-editor');
  if (!host) return;
  closeDiffView({ restore: false });
  const el = bareContainer('ws-diff-view');
  mountIsland(el, <DiffShell icon={FICONS.compare!(13)} title={title} detail={detail} closeIcon={env.PICONS.x!(12)} same={oldContent === newContent} onClose={() => closeDiffView()} />, { sync: true });
  const body = el.querySelector('.ws-diff-body') as HTMLElement;
  let view: ViewLike | null | undefined = null;
  if (oldContent !== newContent) {
    view = env.createUnifiedMergeViewer(body, oldContent, newContent, filename, { readOnly: true });
  }
  projectDiffView = { projectId: project.id, el, view };
  host.replaceChildren(el);
}

export function closeDiffView({ restore = true }: { restore?: boolean } = {}): void {
  const diff = projectDiffView;
  if (!diff) return;
  projectDiffView = null;
  try { diff.view?.destroy?.(); } catch {}
  diff.el.remove();
  unmountIsland(diff.el);
  if (!restore) return;
  const host = env.projectViewer?.querySelector('#ws-editor');
  if (!host) return;
  const ed = projectEditors.get(diff.projectId);
  if (ed?.tabs.tabs.length) host.replaceChildren(ed.host);
  else host.replaceChildren(editorMessage('Pick a file to read or edit it here.'));
}

// --- Reveal in Explorer View ---

/**
 * What a tab's menu does to show its file in the tree of the project's Files
 * tab (editor-tabs.ts), or null when no tree on this window can: a file outside
 * every project's folders, or of another project than the window's.
 */
export function projectTreeReveal(tab: { path: string; data?: ProjectTab['data'] }): (() => unknown) | null {
  // A session window has no project editors: the project's files are opened in the main window.
  if (env.sessionWindow()) return null;
  const data = tab.data || {};
  let project = data.projectId ? env.findTreeProject(data.projectId) : null;
  // The folder it was opened from, while the project still has it.
  const from = project && editorRelativePath(data.root, tab.path) !== null && filesRoots(project).some(r => r.path === data.root);
  let root = project ? (from ? data.root as string : filesRootFor(project, tab.path)) : null;
  if (!root) {
    const owner = editorProjectRoot(tab.path);
    project = owner ? env.findTreeProject(owner.projectId) : null;
    root = project && owner ? owner.root : null;
  }
  const rel = root ? editorRelativePath(root, tab.path) : null;
  if (rel === null || rel.split(/[\\/]/).some(part => FILES_HIDDEN.has(part))) return null;
  if (inProjectWindow() && env.projectWindow()!.projectId !== (project as Project).id) return null;
  return () => revealInProjectTree(project as Project, root as string, rel);
}

/** The project's Files tab on screen with the file's folders open, its row selected and in sight. */
export async function revealInProjectTree(project: Project, root: string, relativePath: string): Promise<void> {
  // As the tree's listings spell it (project-files.js).
  const separator = window.api.platform === 'win32' ? '\\' : '/';
  const parts = relativePath.split(/[\\/]/);
  const rel = parts.join(separator);
  const ui = filesUi(project);
  ui.root = root;
  ui.view = 'explorer';
  const state = filesState(project, root);
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join(separator));
  state.selected = rel;
  if (inProjectWindow()) env.showProjectTab(project, 'files');
  else {
    if (app.activeTab !== 'projects') queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]')?.click();
    env.selectProject(project.id, { tab: 'files' });
  }
  // The tree's selected row is the file the editor shows, so it is opened too.
  await openFileInProjectEditor(project, rel, { root });
  await rerenderFilesTree();
  env.projectViewer?.querySelector(`#ws-files-list .ws-file-row[data-rel="${CSS.escape(rel)}"]`)?.scrollIntoView({ block: 'center' });
}

// --- The same view in the project's window ---
//
// The Files window opened from the main window shows what the project's page
// shows there: the folder's tab, each tree's open folders and selected file,
// and the open files. The main window leaves them in localStorage, which the
// app's windows share; the project's window takes them as it loads, or at once
// when it is already open.

// Older than this, it was left for a window that never opened.
const FILES_VIEW_MAX_AGE_MS = 60 * 1000;

export function filesViewKey(projectId: string): string {
  return `projectWindowFiles:${projectId}`;
}

interface LeftView {
  at: number; root: string; trees: { root: string; expanded: string[]; selected: string | null }[]; files: unknown;
  side: { root: string | null; rel: string | null } | null;
}

/** In the main window, before the project's Files tab opens in its window. */
export function leaveFilesViewForWindow(project: Project): void {
  // The window reads unsaved text from the drafts.
  env.flushViewerDrafts();
  let files: unknown = [];
  try { files = JSON.parse(localStorage.getItem(projectEditorStorageKey(project.id)) || 'null')?.files || []; } catch {}
  const side = projectSideEditor;
  const root = currentFilesRoot(project);
  const view: LeftView = {
    at: Date.now(),
    root,
    trees: [...filesUi(project).roots.values()].map(tree => ({ root: tree.root, expanded: [...tree.expanded], selected: tree.selected })),
    files,
    side: side?.projectId === project.id && side.panel.filePath ? { root: side.root, rel: side.rel } : null,
  };
  try { localStorage.setItem(filesViewKey(project.id), JSON.stringify(view)); } catch {}
}

/** In the project's Files window: take over what the main window left for it. Null when it left nothing. */
export function takeFilesViewFromMain(project: Project): LeftView | null {
  if (!inProjectWindow() || env.projectWindow()?.tab !== 'files') return null;
  const key = filesViewKey(project.id);
  let view: LeftView | null = null;
  try {
    view = JSON.parse(localStorage.getItem(key) || 'null');
    localStorage.removeItem(key);
  } catch {}
  if (!view || !(Date.now() - view.at < FILES_VIEW_MAX_AGE_MS)) return null;
  const ui = filesUi(project);
  ui.root = view.root;
  ui.view = 'explorer';
  for (const tree of view.trees) {
    const state = filesState(project, tree.root);
    state.expanded = new Set(tree.expanded);
    state.selected = tree.selected;
  }
  if (projectDiffView?.projectId === project.id) closeDiffView({ restore: false });
  ensureProjectEditor(project.id).tabs.mirror(view.files);
  return view;
}

/** Draw a project window's page with `draw`, on the main window's view when it left one. */
export function drawWithFilesViewFromMain(project: Project, draw: () => unknown): void {
  const view = takeFilesViewFromMain(project);
  draw();
  if (view?.side) void openFileToSide(project, view.side.root as string, view.side.rel as string);
}

const storageBound = new WeakSet<object>();

/** The project's window follows the view the main window leaves in localStorage (once for a window). */
export function bindProjectWindowStorage(): void {
  if (typeof window === 'undefined' || storageBound.has(window)) return;
  storageBound.add(window);
  window.addEventListener?.('storage', (event) => {
    if (!inProjectWindow() || env.projectWindow()?.tab !== 'files') return;
    if (!event.newValue || event.key !== filesViewKey(env.projectWindow()!.projectId)) return;
    const project = env.findTreeProject(env.projectWindow()!.projectId);
    if (project) drawWithFilesViewFromMain(project, () => env.renderOverview());
  });
}

// --- The tree ---

export async function listProjectDir(project: Project, state: FilesState, rel: string): Promise<DirEntry[]> {
  const cached = state.cache.get(rel);
  if (cached && Date.now() - cached.at < FILES_LIST_TTL_MS) return cached.entries;
  let result: { ok?: boolean; entries?: DirEntry[]; error?: string } | null | undefined;
  const generation = state.cacheGeneration || 0;
  try { result = await window.api.listProjectDirectory(state.root || project.root, rel) as typeof result; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (generation !== (state.cacheGeneration || 0)) return [];
  const entries = result?.ok ? result.entries as DirEntry[] : [];
  state.cache.set(rel, { at: Date.now(), entries, error: result?.ok ? null : (result?.error || 'Could not read the folder') });
  return entries;
}

/**
 * After a file action anywhere (this tab, a session's file browser): drop the
 * listings, follow a renamed or moved entry in every tab's selection, open
 * folders, Timeline and editors, and close what was deleted.
 */
export async function applyProjectFileAction(change: ActionResult): Promise<void> {
  const follows = !['create', 'duplicate', 'copy'].includes(change.action as string);
  for (const [projectId, ui] of Object.entries(env.projectsUi.filesByProject || {})) {
    const project = env.findTreeProject(projectId);
    if (!project || !ui?.roots) continue;
    for (const state of ui.roots.values()) {
      state.cache.clear();
      state.cacheGeneration = (state.cacheGeneration || 0) + 1;
      state.renderRequest = (state.renderRequest || 0) + 1;
      if (!follows) continue;
      const selected = remapFileActionRelative(state.root, state.selected, change) ?? null;
      if (selected !== state.selected) state.openRequest = (state.openRequest || 0) + 1;
      state.selected = selected;
      state.expanded = new Set([...state.expanded].map(rel => remapFileActionRelative(state.root, rel, change)).filter(Boolean) as string[]);
      if (state.picked?.size) state.picked = new Set([...state.picked].map(rel => remapFileActionRelative(state.root, rel, change)).filter(Boolean) as string[]);
      if (state.timeline) {
        const rel = remapFileActionRelative(state.root, state.timeline.rel, change);
        if (!rel) state.timeline = null;
        else if (rel !== state.timeline.rel) state.timeline = { ...state.timeline, rel, name: env.pathBasename(rel), data: null };
      }
    }
    if (!follows) continue;
    for (const key of env.projectsUi.files.keys()) {
      if (!key.startsWith(projectId + ':')) continue;
      const rel = key.slice(projectId.length + 1);
      if (remapFileActionRelative(project.root, rel, change) !== rel) env.projectsUi.files.delete(key);
    }
  }
  if (follows) {
    for (const clip of [filesClipboard, filesCompareSource]) {
      if (!clip) continue;
      const next = remapFileActionPath(projectEntryPath(clip.root, clip.rel), change);
      if (next === projectEntryPath(clip.root, clip.rel)) continue;
      if (clip === filesClipboard) filesClipboard = null; else filesCompareSource = null;
    }
    for (const ed of allProjectEditors()) {
      for (const tab of [...ed.tabs.tabs] as ProjectTab[]) {
        const next = remapFileActionPath(tab.path, change);
        if (next === tab.path) continue;
        // To the Trash: the tab goes, and its unsaved edits with it, as the question said.
        if (!next) { ed.tabs.remove(tab, { discard: true }); continue; }
        const project = env.findTreeProject(tab.data.projectId);
        const root = project ? filesRootFor(project, next) : null;
        await ed.tabs.relocate(tab, next, root ? { root, rel: relativeIn(root, next) } : ({ root: null, rel: null } as unknown as EditorTab['data']));
      }
    }
    const side = projectSideEditor;
    if (side?.panel.filePath) {
      const next = remapFileActionPath(side.panel.filePath, change);
      if (next !== side.panel.filePath) {
        const project = env.findTreeProject(side.projectId);
        const root = next && project ? filesRootFor(project, next) : null;
        if (root) {
          side.root = root;
          side.rel = relativeIn(root, next as string);
          await side.panel.relocate(env.pathBasename(side.rel), next as string);
        } else {
          closeSideEditor({ discard: !next });
        }
      }
    }
    // The sidebar's Files tab holds files of any folder (files-view.js).
    await env.applyFilesViewFileAction(change);
  }
  await rerenderFilesTree();
}

export async function rerenderFilesTree(): Promise<void> {
  const project = env.selectedProject();
  const list = env.projectViewer?.querySelector('#ws-files-list') as HTMLElement | null | undefined;
  if (!project || !list?.isConnected) return;
  const state = filesState(project, list.dataset.root || currentFilesRoot(project));
  await renderFileTree(project, list, state);
  renderTimeline(project, state);
}

/** What a tree drew: the rows as they were made, and what repainting them for a tick or a selection changes. */
interface RowBase {
  entry: DirEntry;
  ticked: boolean;
  isDir: boolean;
  open: boolean;
  cut: boolean;
  depth: number;
  title: string;
  twistie: string;
  icon: string;
  click: FileRowView['onClick'];
  contextMenu: FileRowView['onContextMenu'];
  keyDown: FileRowView['onKeyDown'];
}
interface TreePaint { state: FilesState; rows: RowBase[]; selecting: boolean; selected: string | null; refreshed: boolean }
const treePaints = new WeakMap<HTMLElement, TreePaint>();

/** The rows of a tree on screen, in the React root of its list. */
function paintTree(list: HTMLElement, paint: TreePaint): void {
  const { state, selecting, refreshed } = paint;
  const rows: FileRowView[] = paint.rows.map(base => {
    const { entry, isDir } = base;
    const picked = refreshed ? state.picked.has(entry.relativePath) : selecting && state.picked.has(entry.relativePath);
    return {
      rel: entry.relativePath, isDir, binary: !isDir && entry.type !== 'file', selected: paint.selected === entry.relativePath, cut: base.cut, picked, tickedAtDraw: base.ticked,
      checkbox: selecting, ariaSelected: selecting || refreshed, expanded: isDir ? base.open : null,
      // With selection on, a column of checkboxes comes first, before the indent.
      paddingLeft: 4 + (selecting ? 20 : 0) + base.depth * 12,
      title: base.title, name: entry.name, twistie: base.twistie, icon: base.icon,
      onClick: base.click, onContextMenu: base.contextMenu, onKeyDown: base.keyDown,
    };
  });
  mountIsland(list, <FileRows rows={rows} />, { sync: true });
}

/** A line where the tree has nothing to list. */
function paintListNote(list: HTMLElement, text: string): void {
  treePaints.delete(list);
  mountIsland(list, <Note className="ws-card-text muted">{text}</Note>, { sync: true });
}

export async function renderFileTree(project: Project, list: HTMLElement, state: FilesState): Promise<void> {
  const request = state.renderRequest = (state.renderRequest || 0) + 1;
  const rows: { entry: DirEntry; depth: number }[] = [];
  async function walk(rel: string, depth: number): Promise<void> {
    const entries = await listProjectDir(project, state, rel);
    for (const entry of entries) {
      if (FILES_HIDDEN.has(entry.name)) continue;
      rows.push({ entry, depth });
      if (entry.type === 'directory' && state.expanded.has(entry.relativePath)) await walk(entry.relativePath, depth + 1);
    }
  }
  await walk('', 0);
  if (!list.isConnected || state.renderRequest !== request) return;
  state.visibleRels = rows.map(({ entry }) => entry.relativePath);
  list.classList.toggle('is-selecting', !!state.selecting);
  const active = activeElementInPage();
  const focused = list.contains(active) ? (active as HTMLElement | null)?.dataset?.rel : null;
  treePaints.delete(list);
  const rootError = state.cache.get('')?.error;
  if (rootError) { paintListNote(list, rootError); return; }
  if (!rows.length) { paintListNote(list, state.root === project.root ? 'The project folder is empty.' : 'This folder is empty.'); return; }
  const root = state.root;
  const bases: RowBase[] = rows.map(({ entry, depth }) => {
    const isDir = entry.type === 'directory';
    const open = isDir && state.expanded.has(entry.relativePath);
    const cut = filesClipboard?.mode === 'cut' && filesClipboard.root === root && filesClipboard.rel === entry.relativePath;
    const activate = async (): Promise<void> => {
      if (isDir) {
        if (open) state.expanded.delete(entry.relativePath); else state.expanded.add(entry.relativePath);
        await renderFileTree(project, list, state);
        list.querySelector<HTMLElement>(`.ws-file-row[data-rel="${CSS.escape(entry.relativePath)}"]`)?.focus();
        return;
      }
      if (entry.type !== 'file') return;
      await openFileInProjectEditor(project, entry.relativePath, { allowExternal: true, root });
    };
    return {
      entry, isDir, open, cut, depth, ticked: !!state.selecting && state.picked.has(entry.relativePath),
      title: entry.type === 'file' && entry.viewable === false ? entry.relativePath + '\nOpen in default application' : entry.relativePath,
      twistie: isDir ? (open ? env.PICONS.chevronDown!(12) : env.PICONS.chevronRight!(12)) : '',
      icon: env.fileIconHtml(entry.name, { dir: isDir, open }),
      click: (event: ReactMouseEvent<HTMLElement>) => {
        // The checkbox only ticks; the rest of the row still opens.
        const target = event.target as HTMLInputElement | null;
        if (target?.classList?.contains('ws-file-check')) {
          event.stopPropagation();
          setFilePicked(list, state, entry.relativePath, target.checked);
          return;
        }
        activate();
      },
      contextMenu: (event) => {
        event.preventDefault();
        event.stopPropagation();
        showMenu(explorerMenuItems(project, root, entry), { x: event.clientX, y: event.clientY });
      },
      keyDown: (event) => {
        if (state.selecting && event.key === ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          event.stopPropagation();
          setFilePicked(list, state, entry.relativePath, !state.picked.has(entry.relativePath));
          return;
        }
        onExplorerKey(event.nativeEvent, project, root, entry, event.currentTarget, activate);
      },
    };
  });
  const paint: TreePaint = { state, rows: bases, selecting: !!state.selecting, selected: state.selected, refreshed: false };
  treePaints.set(list, paint);
  paintTree(list, paint);
  if (focused) list.querySelector<HTMLElement>(`.ws-file-row[data-rel="${CSS.escape(focused)}"]`)?.focus();
  refreshPickedCount(list, state);
}

// --- Selection: tick rows, then Delete N Selected (the "•••" menu) ---

/** Tick or untick one row, without rebuilding the tree. */
export function setFilePicked(list: HTMLElement, state: FilesState, rel: string, on: boolean): void {
  const next = new Set(state.picked);
  if (on) next.add(rel); else next.delete(rel);
  state.picked = next;
  refreshPicks(list, state);
}

/** Bring the checkboxes, the rows and the count in line with state.picked. */
export function refreshPicks(list: HTMLElement, state: FilesState): void {
  const paint = treePaints.get(list);
  if (paint) {
    paint.refreshed = true;
    paintTree(list, paint);
  }
  refreshPickedCount(list, state);
}

export function refreshPickedCount(list: HTMLElement, state: FilesState): void {
  const count = list.closest('.ws-files-side')?.querySelector<HTMLElement>('.ws-files-count');
  if (!count) return;
  count.hidden = !state.selecting;
  count.textContent = state.selecting ? `${state.picked.size} selected` : '';
}

/** The selection part of the "•••" menu. */
export function explorerSelectionItems(project: Project, root: string, body: ParentNode, state: FilesState): MenuItemSpec[] {
  const list = () => body.querySelector<HTMLElement>('#ws-files-list');
  const rerender = async () => { const el = list(); if (el) await renderFileTree(project, el, state); };
  if (!state.selecting) {
    return [{ label: 'Enable Selection', icon: FICONS.select!(14), onClick: async () => { state.selecting = true; await rerender(); } }];
  }
  const count = state.picked.size;
  const set = (picked: Set<string>) => { state.picked = picked; const el = list(); if (el) refreshPicks(el, state); };
  return [
    { head: `${count} selected` },
    { label: 'Select All', onClick: () => set(FileSelection.selectAll(state.visibleRels)) },
    { label: 'Deselect All', disabled: !count, onClick: () => set(new Set()) },
    { label: 'Invert Selection', onClick: () => set(FileSelection.invertSelection(state.visibleRels, state.picked)) },
    { sep: true },
    {
      label: count ? `Delete ${count} Selected…` : 'Delete Selected…',
      icon: env.PICONS.trash!(14),
      danger: true,
      disabled: !count,
      onClick: () => explorerTrashPicked(project, root, state, list),
    },
    { sep: true },
    { label: 'Cancel Selection', icon: env.PICONS.x!(13), onClick: async () => { state.selecting = false; state.picked = new Set(); await rerender(); } },
  ];
}

/** Move the ticked entries to the Trash, after one question from main. */
export async function explorerTrashPicked(project: Project, root: string, state: FilesState, list: () => HTMLElement | null): Promise<void> {
  const rels = FileSelection.topLevelPicks([...state.picked]);
  if (!rels.length) return;
  const blocked = rels.filter(rel => !env.canManageBrowserEntry(root, rel));
  if (blocked.length) {
    alertOnTarget(`Resolve or close the open diff before deleting:\n${blocked.join('\n')}`);
    return;
  }
  let result: ActionResult | null | undefined;
  try { result = await window.api.trashProjectEntries(root, rels) as ActionResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not move the items to the Trash.'); return; }
  if (result.cancelled) return;
  const failed = new Set((result.failed || []).map(item => item.rel));
  // What could not go stays ticked; when everything went, selection ends.
  state.picked = new Set([...state.picked].filter(rel => failed.has(rel)));
  if (!failed.size) state.selecting = false;
  if (result.removed?.length) await explorerResult(project, result, 'Could not move the items to the Trash.');
  else { const el = list(); if (el) await renderFileTree(project, el, state); }
  if (failed.size) alertOnTarget(FileSelection.failuresText(result.failed));
}

/** The explorer's shortcuts on a focused row (or on the empty tree for `entry` null, which has nothing to `activate`). */
export function onExplorerKey(event: KeyboardEvent, project: Project, root: string, entry: DirEntry | null, row: HTMLElement | null, activate?: () => unknown): void {
  const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;
  const key = event.key;
  const act = (fn: () => unknown): void => { event.preventDefault(); event.stopPropagation(); fn(); };
  if (event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyF' && (!entry || entry.type === 'directory')) {
    return act(() => env.openFilesSearch(project, { root, include: entry?.relativePath || '' }));
  }
  if (key === 'ContextMenu' || (event.shiftKey && key === 'F10')) {
    return act(() => showMenu(explorerMenuItems(project, root, entry), entry ? { anchor: row } : { x: 40, y: 120 }));
  }
  if (mod && !event.altKey && !event.shiftKey && key.toLowerCase() === 'v') return act(() => explorerPaste(project, root, entry));
  if (!entry) return;
  const rel = entry.relativePath;
  if (mod && event.altKey && event.shiftKey && key.toLowerCase() === 'c') return act(() => window.api.writeClipboard(rel));
  if (mod && event.altKey && !event.shiftKey && (key.toLowerCase() === 'c' || event.code === 'KeyC')) return act(() => window.api.writeClipboard(projectEntryPath(root, rel)));
  if (mod && event.altKey && (key.toLowerCase() === 'r' || event.code === 'KeyR')) return act(() => explorerManage(project, root, entry, 'reveal'));
  if (mod && !event.altKey && !event.shiftKey && key.toLowerCase() === 'c') return act(() => explorerClip(project, root, entry, 'copy'));
  if (mod && !event.altKey && !event.shiftKey && key.toLowerCase() === 'x') return act(() => explorerClip(project, root, entry, 'cut'));
  if ((mod && key === 'Backspace') || (!isMacPlatform() && key === 'Delete')) return act(() => explorerManage(project, root, entry, 'trash'));
  if (event.ctrlKey && key === 'Enter' && entry.type === 'file') return act(() => openFileToSide(project, root, rel));
  if ((isMacPlatform() && key === 'Enter' && !event.metaKey && !event.ctrlKey) || key === 'F2') return act(() => explorerManage(project, root, entry, 'rename'));
  if (key === ' ' || (!isMacPlatform() && key === 'Enter') || (event.metaKey && key === 'ArrowDown')) return act(activate as () => unknown);
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    return act(() => ((key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling) as HTMLElement | null | undefined)?.focus());
  }
  if (key === 'ArrowRight' && entry.type === 'directory' && row?.getAttribute('aria-expanded') === 'false') return act(activate as () => unknown);
  if (key === 'ArrowLeft' && entry.type === 'directory' && row?.getAttribute('aria-expanded') === 'true') return act(activate as () => unknown);
}

// --- Actions ---

export async function explorerResult(project: Project, result: ActionResult | null | undefined, fallback: string): Promise<ActionResult | null> {
  if (!result?.ok) { alertOnTarget(result?.error || fallback); return null; }
  if (result.cancelled) return null;
  await applyProjectFileAction(result);
  // A session's file browser follows renames and moves the same way.
  if (['rename', 'trash', 'trash-many', 'move'].includes(result.action as string)) await env.applyBrowserFileAction(result);
  return result;
}

export async function explorerManage(project: Project, root: string, entry: DirEntry, action: string): Promise<void> {
  if ((action === 'rename' || action === 'trash') && !env.canManageBrowserEntry(root, entry.relativePath)) {
    alertOnTarget('Resolve or close the open diff for this item before changing it.');
    return;
  }
  let name: string | null | undefined;
  if (action === 'rename') {
    name = await showPromptDialog({ title: 'Rename ' + entry.name, label: 'Name', value: entry.name, confirm: 'Rename' });
    if (!name || name === entry.name) return;
  }
  let result: ActionResult | null | undefined;
  try { result = await window.api.manageProjectEntry(root, entry.relativePath, action, name) as ActionResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (action === 'reveal' || action === 'open-folder') { if (!result?.ok) alertOnTarget(result?.error || 'Could not show the item.'); return; }
  await explorerResult(project, result, 'Could not complete the file action.');
}

export async function explorerNewEntry(project: Project, root: string, folderRel: string, kind: 'file' | 'folder'): Promise<void> {
  const where = folderRel ? `${env.pathBasename(root)}/${folderRel}` : env.pathBasename(root);
  const name = await showPromptDialog({
    title: kind === 'file' ? 'New File' : 'New Folder', label: 'Name', confirm: 'Create',
    placeholder: kind === 'file' ? 'notes.md' : 'docs',
    help: `In ${where}. Use / to create folders on the way, as in docs/notes.md.`,
  });
  if (!name) return;
  let result: ActionResult | null | undefined;
  try { result = await window.api.createProjectEntry(root, folderRel, name, kind) as ActionResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!await explorerResult(project, result, `Could not create the ${kind}.`)) return;
  const state = filesState(project, root);
  // Show the new entry: open the folders on the way, and open a new file in the editor.
  const relativePath = (result as ActionResult).relativePath as string;
  const parts = relativePath.split(/[\\/]/);
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join('/'));
  if (kind === 'folder') state.expanded.add(relativePath);
  await rerenderFilesTree();
  if (kind === 'file') await openFileInProjectEditor(project, relativePath, { root });
}

export function explorerClip(project: Project, root: string, entry: DirEntry, mode: 'copy' | 'cut'): void {
  filesClipboard = { mode, root, rel: entry.relativePath, name: entry.name, isDir: entry.type === 'directory' };
  void rerenderFilesTree();
}

export async function explorerPaste(project: Project, root: string, entry: DirEntry | null): Promise<void> {
  const clip = filesClipboard;
  if (!clip) return;
  const folderRel = !entry ? '' : entry.type === 'directory' ? entry.relativePath : parentRelative(entry.relativePath);
  let result: ActionResult | null | undefined;
  try { result = await window.api.pasteProjectEntry(clip.root, clip.rel, root, folderRel, clip.mode === 'cut' ? 'move' : 'copy') as ActionResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (clip.mode === 'cut' && result?.ok) filesClipboard = null;
  if (!await explorerResult(project, result, 'Could not paste.')) return;
  if (folderRel) filesState(project, root).expanded.add(folderRel);
  await rerenderFilesTree();
}

export async function explorerDuplicate(project: Project, root: string, entry: DirEntry): Promise<void> {
  let result: ActionResult | null | undefined;
  try { result = await window.api.duplicateProjectEntry(root, entry.relativePath) as ActionResult; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  await explorerResult(project, result, 'Could not duplicate the item.');
}

export async function compareProjectFiles(project: Project, left: CompareSource, right: CompareSource): Promise<void> {
  const [a, b] = await Promise.all([left, right].map(side => (window.api.readProjectFile(side.root, side.rel) as Promise<ReadResult>).catch(err => ({ ok: false, error: (err as Error).message } as ReadResult))));
  for (const [side, result] of [[left, a], [right, b]] as [CompareSource, ReadResult][]) {
    if (!result?.ok) { alertOnTarget(`${side.name}: ${result?.error || 'Could not read the file.'}`); return; }
    if (typeof result.content !== 'string') { alertOnTarget(`${side.name} is not a text file, so it cannot be compared.`); return; }
  }
  showDiffView(project, { title: `${left.name} ↔ ${right.name}`, detail: `${left.rel} ↔ ${right.rel}`, oldContent: (a as ReadResult).content as string, newContent: (b as ReadResult).content as string, filename: right.name });
}

// --- Open With… (macOS): the editor, the default application, or one picked ---





export async function openWithApp(root: string, rel: string, appPath: string | null): Promise<void> {
  let result: { ok?: boolean; error?: string; appPath?: string; appName?: string } | null | undefined;
  try { result = await window.api.openFileWithApp(projectEntryPath(root, rel), root, appPath) as typeof result; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not open the file.'); return; }
  if (result.appPath) rememberOpenWithApp({ path: result.appPath, name: result.appName as string });
}

export async function openWithDefaultApp(root: string, rel: string): Promise<void> {
  try {
    const opened = await window.api.openFileExternally(projectEntryPath(root, rel), root) as { ok?: boolean; error?: string } | null | undefined;
    if (!opened?.ok) alertOnTarget(opened?.error || 'Could not open the file in its default application.');
  } catch (err) {
    alertOnTarget((err as Error).message || 'Could not open the file in its default application.');
  }
}

export function openWithItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const rel = entry.relativePath;
  const items: MenuItemSpec[] = [
    { label: 'Axiboard Editor', icon: env.PICONS.file!(14), disabled: !entry.viewable, hint: entry.viewable ? '' : 'no preview', onClick: () => openFileInProjectEditor(project, rel, { root }) },
    { label: 'Default Application', icon: env.ICONS.fileOutput!(14), onClick: () => openWithDefaultApp(root, rel) },
  ];
  if (isMacPlatform()) {
    const recent = recentOpenWithApps();
    if (recent.length) items.push({ sep: true }, ...recent.map(app => ({ label: app.name, onClick: () => openWithApp(root, rel, app.path) })));
    items.push({ sep: true }, { label: 'Other Application…', onClick: () => openWithApp(root, rel, null) });
  }
  return items;
}

// --- Chats: add a file to a running chat, or start one with it ---

/** The project's CLI sessions that are running, the most recent first. */
export function runningChatsOf(project: Project): SessionRow[] {
  const live = env.activePtyIds ?? new Set<string>();
  const time = (s: SessionRow): number => env.sessionEventTime(s) || Date.parse((s.modified || 0) as string) || 0;
  return env.projectSessionsAll(project).filter(s => live.has(s.sessionId) && s.type !== 'terminal').sort((a, b) => time(b) - time(a));
}


export function addFileToChat(session: SessionRow, filePath: string): void {
  window.api.sendInput(session.sessionId, chatMentionFor(session.runtime, session.projectPath, filePath));
  env.openSession(session);
}

interface Prefill { text: string; timer: ReturnType<typeof setTimeout>; deadline: number }

// A new chat gets the mention once its CLI has drawn itself and gone quiet,
// so the text lands in the prompt rather than in the startup output.
const chatPrefills = new Map<string, Prefill>(); // sessionId → { text, timer, deadline }
let chatPrefillListening = false;

export function prefillChatWhenReady(sessionId: string, text: string): void {
  if (!chatPrefillListening && window.api.onTerminalData) {
    chatPrefillListening = true;
    window.api.onTerminalData((id) => {
      const waiting = chatPrefills.get(id as string);
      if (!waiting) return;
      clearTimeout(waiting.timer);
      waiting.timer = setTimeout(() => sendChatPrefill(id as string), Date.now() > waiting.deadline ? 0 : 900);
    });
  }
  const deadline = Date.now() + 20000;
  chatPrefills.set(sessionId, { text, deadline, timer: setTimeout(() => sendChatPrefill(sessionId), 20000) });
}

export function sendChatPrefill(sessionId: string): void {
  const waiting = chatPrefills.get(sessionId);
  if (!waiting) return;
  chatPrefills.delete(sessionId);
  clearTimeout(waiting.timer);
  window.api.sendInput(sessionId, waiting.text);
}

export async function addFileToNewChat(project: Project, filePath: string, runtime: string): Promise<void> {
  const target = env.launchTargetFor(project);
  const options = await env.resolveDefaultSessionOptions(target);
  options.runtime = runtime;
  const sessionId = await env.launchNewSession(target, options);
  if (sessionId) prefillChatWhenReady(sessionId, chatMentionFor(runtime, target.projectPath, filePath));
}

export function chatMenuItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const filePath = projectEntryPath(root, entry.relativePath);
  const kind = entry.type === 'directory' ? 'Folder' : 'File';
  const chats = runningChatsOf(project);
  const toChat: MenuItemSpec = chats.length === 1
    ? { label: `Add ${kind} to Chat`, icon: FICONS.chat!(14), hint: env.sessionTitle(chats[0] as SessionRow).slice(0, 28), onClick: () => addFileToChat(chats[0] as SessionRow, filePath) }
    : chats.length
      ? { label: `Add ${kind} to Chat`, icon: FICONS.chat!(14), submenu: chats.map(s => ({ label: env.sessionTitle(s), icon: env.cliIcon(s, 13), onClick: () => addFileToChat(s, filePath) })) }
      : { label: `Add ${kind} to Chat`, icon: FICONS.chat!(14), disabled: true, hint: 'no running chat' };
  return [
    toChat,
    {
      label: `Add ${kind} to New Chat`, icon: env.PICONS.plus!(14),
      submenu: env.LAUNCH_CLIS.map(cli => ({ label: env.harnessLabel(cli), icon: env.harnessIcon(cli, 14, env.cliIconClass(cli)), onClick: () => addFileToNewChat(project, filePath, cli) })),
    },
  ];
}

// --- The context menu ---

export function explorerMenuItems(project: Project, root: string, entry: DirEntry | null): MenuItemSpec[] {
  const mac = isMacPlatform();
  const manager = mac ? 'Finder' : window.api.platform === 'win32' ? 'Explorer' : 'File Manager';
  const isDir = !entry || entry.type === 'directory';
  const rel = entry?.relativePath || '';
  const folderRel = isDir ? rel : parentRelative(rel);
  const items: MenuItemSpec[] = [{ head: entry ? entry.name : env.pathBasename(root) }];
  if (isDir) {
    items.push(
      { label: 'New File…', icon: FICONS.newFile!(14), onClick: () => explorerNewEntry(project, root, rel, 'file') },
      { label: 'New Folder…', icon: FICONS.newFolder!(14), onClick: () => explorerNewEntry(project, root, rel, 'folder') },
      { sep: true },
      { label: 'Find in Folder…', icon: env.PICONS.search!(14), hint: filesKeyHint('⌥⇧F', 'Shift+Alt+F'), onClick: () => env.openFilesSearch(project, { root, include: rel }) },
      { sep: true },
    );
  } else {
    const file = entry as DirEntry;
    items.push(
      { label: 'Open to the Side', icon: FICONS.side!(14), hint: filesKeyHint('⌃↩', 'Ctrl+Enter'), disabled: file.type !== 'file' || !file.viewable, onClick: () => openFileToSide(project, root, rel) },
      { label: 'Open With…', icon: env.ICONS.fileOutput!(14), disabled: file.type !== 'file', submenu: file.type === 'file' ? openWithItems(project, root, file) : null },
    );
  }
  items.push(
    entry
      ? { label: `Reveal in ${manager}`, icon: env.ICONS.folderOpen!(14), hint: filesKeyHint('⌥⌘R', 'Shift+Alt+R'), onClick: () => explorerManage(project, root, entry, 'reveal') }
      : { label: `Open in ${manager}`, icon: env.ICONS.folderOpen!(14), onClick: async () => { const r = await window.api.openPath(root) as { error?: string } | null | undefined; if (r?.error) alertOnTarget(r.error); } },
    { label: 'Open in Integrated Terminal', icon: env.PICONS.terminal!(14), onClick: () => env.launchTerminalSession({ ...env.launchTargetFor(project), projectPath: projectEntryPath(root, folderRel) }) },
    { sep: true },
  );
  if (entry && !isDir) {
    const source = filesCompareSource;
    const sameAsSource = source && source.root === root && source.rel === rel;
    items.push({ label: 'Select for Compare', icon: FICONS.compare!(14), onClick: () => { filesCompareSource = { root, rel, name: entry.name }; } });
    if (source && !sameAsSource) {
      items.push({ label: 'Compare with Selected', hint: source.name, onClick: () => compareProjectFiles(project, source, { root, rel, name: entry.name }) });
    }
    items.push({ sep: true });
  }
  if (entry) {
    items.push(...chatMenuItems(project, root, entry), { sep: true });
    items.push({ label: 'Open Timeline', icon: env.PICONS.clock!(14), onClick: () => openTimeline(project, root, entry) });
    // The file's functions, classes and routes in the code graph (views/knowledge/links.tsx).
    if (!isDir && env.knIsAttached(project, root)) {
      items.push({ label: 'Symbols in Node Knowledge', icon: env.PICONS.search!(14), onClick: () => env.knOpenFileSymbols(project, root, rel) });
    }
    items.push({ sep: true });
    items.push(
      { label: 'Cut', icon: FICONS.cut!(14), hint: filesKeyHint('⌘X', 'Ctrl+X'), onClick: () => explorerClip(project, root, entry, 'cut') },
      { label: 'Copy', icon: FICONS.copy!(14), hint: filesKeyHint('⌘C', 'Ctrl+C'), onClick: () => explorerClip(project, root, entry, 'copy') },
    );
  }
  items.push(
    { label: 'Paste', icon: FICONS.paste!(14), hint: filesClipboard ? filesKeyHint('⌘V', 'Ctrl+V') : '', disabled: !filesClipboard, onClick: () => explorerPaste(project, root, entry) },
    { sep: true },
    { label: 'Copy Path', hint: filesKeyHint('⌥⌘C', 'Shift+Alt+C'), onClick: () => window.api.writeClipboard(projectEntryPath(root, rel)) },
  );
  if (entry) {
    items.push(
      { label: 'Copy Relative Path', hint: filesKeyHint('⌥⇧⌘C', 'Ctrl+Shift+Alt+C'), onClick: () => window.api.writeClipboard(rel) },
      { sep: true },
      { label: 'Rename…', icon: env.PICONS.pencil!(14), hint: filesKeyHint('↩', 'F2'), onClick: () => explorerManage(project, root, entry, 'rename') },
      { label: 'Delete', icon: env.PICONS.trash!(14), hint: filesKeyHint('⌘⌫', 'Delete'), danger: true, onClick: () => explorerManage(project, root, entry, 'trash') },
      { sep: true },
      { label: 'Duplicate', icon: FICONS.copy!(14), onClick: () => explorerDuplicate(project, root, entry) },
    );
  }
  return items;
}

// --- Timeline: the commits that changed a file, under the tree ---


export async function openTimeline(project: Project, root: string, entry: DirEntry): Promise<void> {
  const state = filesState(project, root);
  state.timeline = { rel: entry.relativePath, name: entry.name, isDir: entry.type === 'directory', data: null, error: null, request: 0 };
  if (currentFilesRoot(project) !== root) { filesUi(project).root = root; env.renderOverview(); }
  await loadTimeline(project, state);
}

export async function loadTimeline(project: Project, state: FilesState): Promise<void> {
  const timeline = state.timeline;
  if (!timeline) return;
  const request = timeline.request = (timeline.request || 0) + 1;
  timeline.loading = true;
  renderTimeline(project, state);
  let result: (TimelineData & { error?: string }) | null | undefined;
  try { result = await window.api.getFileTimeline(state.root, timeline.rel) as typeof result; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (state.timeline !== timeline || timeline.request !== request) return;
  timeline.loading = false;
  timeline.data = result?.ok ? result : null;
  timeline.error = result?.ok ? null : (result?.error || 'Could not read the history.');
  renderTimeline(project, state);
}

export function renderTimeline(project: Project, state: FilesState): void {
  const pane = env.projectViewer?.querySelector('#ws-timeline') as HTMLElement | null | undefined;
  if (!pane || pane.dataset.root !== state.root) return;
  const timeline = state.timeline;
  pane.hidden = !timeline;
  if (!timeline) { unmountIsland(pane, { sync: true }); pane.replaceChildren(); return; }
  const data = timeline.data;
  let note: string | null = null;
  const rows: TimelineRowView[] = [];
  if (timeline.loading && !data) note = 'Reading the history…';
  else if (timeline.error) note = timeline.error;
  else if (!data?.repoRoot) note = 'Not in a Git repository, so there is no history to show.';
  else {
    const items: TimelineEntry[] = [];
    if (data.uncommitted) items.push({ hash: null, subject: 'Uncommitted changes', meta: 'Working tree' });
    for (const entry of data.entries || []) items.push({ ...entry, meta: `${entry.authorName} · ${timelineAgo(entry.date as number)}` });
    if (!items.length) note = 'No commits yet.';
    items.forEach((item, index) => {
      const open = () => (timeline.isDir ? (item.hash && showCommitInGitGraph(project, data.repoRoot as string, item.hash)) : openTimelineChange(project, state, item));
      rows.push({
        key: `${index}:${item.hash ?? ''}`,
        working: !item.hash,
        title: item.hash ? `${item.shortHash} · ${item.authorName} <${item.authorEmail}>\n${new Date(item.date as number).toLocaleString()}\n\n${item.subject}` : 'Changes not committed yet',
        subject: item.subject,
        meta: item.meta as string,
        onOpen: () => { open(); },
        onContextMenu: (event) => {
          event.preventDefault();
          showMenu(timelineMenuItems(project, state, item), { x: event.clientX, y: event.clientY });
        },
      });
    });
  }
  mountIsland(pane, (
    <TimelineView
      rel={timeline.rel} name={timeline.name} refreshIcon={env.PICONS.refresh!(13)} closeIcon={env.PICONS.x!(12)}
      onRefresh={() => { void loadTimeline(project, state); }}
      onClose={() => { state.timeline = null; renderTimeline(project, state); }}
      note={note} rows={rows}
    />
  ), { sync: true });
}

export async function openTimelineChange(project: Project, state: FilesState, item: TimelineEntry): Promise<void> {
  const timeline = state.timeline as Timeline;
  let result: { ok?: boolean; error?: string; oldContent?: string; newContent?: string } | null | undefined;
  try { result = await window.api.getFileTimelineDiff(state.root, timeline.rel, item.hash, item.path || undefined, item.oldPath || undefined) as typeof result; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not read this change.'); return; }
  const what = item.hash ? `${item.shortHash} · ${item.subject}` : 'Uncommitted changes';
  showDiffView(project, { title: timeline.name, detail: what, oldContent: result.oldContent as string, newContent: result.newContent as string, filename: timeline.name });
}

export async function openTimelineVersion(project: Project, state: FilesState, item: TimelineEntry): Promise<void> {
  const timeline = state.timeline as Timeline;
  let result: { ok?: boolean; error?: string; content?: string } | null | undefined;
  try { result = await window.api.getFileAtCommit(state.root, timeline.rel, item.hash, item.path || undefined) as typeof result; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not read this version.'); return; }
  showDiffView(project, { title: `${timeline.name} at ${item.shortHash}`, detail: item.subject, oldContent: result.content as string, newContent: result.content as string, filename: timeline.name });
  // Same text on both sides reads as "No differences"; show the version itself instead.
  const body = env.projectViewer?.querySelector('.ws-diff-view .ws-diff-body');
  if (body) {
    body.replaceChildren();
    const view = env.createReadOnlyViewer(body as HTMLElement, result.content as string, timeline.name);
    if (projectDiffView) projectDiffView.view = view;
  }
}

/** The attached folder that is this repository, for History (the Git Graph) in the Git tab. */
export function gitGraphFolderFor(project: Project, repoRoot: string): FolderRef | null {
  const norm = (p: unknown): string => String(p || '').replace(/[\\/]+$/, '');
  return (project.folders || []).find(f => norm(f?.path) === norm(repoRoot) || norm(f?.realPath) === norm(repoRoot)) || null;
}

export function showCommitInGitGraph(project: Project, repoRoot: string, hash: string): void {
  const folder = gitGraphFolderFor(project, repoRoot);
  if (!folder) return;
  const state = env.gitGraphState(project.id);
  // The view first: switching to History hands it the repositories of the one
  // left, and the choice below has to come after that.
  env.setProjectGitView(project, 'history');
  // A History already showing several repositories, this one among them, keeps
  // them (the commit is focused in its own row); otherwise it shows this one.
  const shown = Array.isArray(state.selectedRepos) ? state.selectedRepos as string[] : [];
  const keeps = shown.length > 1 && shown.includes(folder.path);
  if (!keeps) {
    const alreadyShown = state.selectedRepo === folder.path && shown.length <= 1;
    state.selectedRepos = [folder.path];
    if (!alreadyShown) {
      state.selectedRepo = folder.path;
      state.selectedHash = null;
      state.detailsData = null;
      state.repositories = null;
      env.gitGraphSaveUiPrefs(project.id, state);
    }
  }
  state.pendingFocusHash = hash;
  state.pendingFocusRepo = folder.path;
  state.focusTries = 0;
  env.showProjectTab(project, 'git');
  // Already loaded: the commit can be picked right away.
  const body = env.projectViewer?.querySelector('#git-workspace-view');
  if (state.repositories && body && (state.rows || []).length) env.gitGraphFocusPending(project, state, body);
}

export function timelineMenuItems(project: Project, state: FilesState, item: TimelineEntry): MenuItemSpec[] {
  const timeline = state.timeline as Timeline;
  const data = timeline?.data;
  const inGraph = !!(item.hash && data?.repoRoot && gitGraphFolderFor(project, data.repoRoot));
  const items: MenuItemSpec[] = [{ head: item.hash ? item.shortHash : 'Working tree' }];
  if (!timeline.isDir) {
    items.push({ label: 'Open Changes', icon: FICONS.compare!(14), onClick: () => openTimelineChange(project, state, item) });
    if (item.hash) items.push({ label: 'Open File at This Version', icon: env.PICONS.file!(14), onClick: () => openTimelineVersion(project, state, item) });
  }
  if (item.hash) {
    items.push(
      { label: 'Show in Git Graph', icon: env.PICONS.merge!(14), disabled: !inGraph, hint: inGraph ? '' : 'attach the repository', onClick: () => showCommitInGitGraph(project, (data as TimelineData).repoRoot as string, item.hash as string) },
      { sep: true },
      { label: 'Copy Commit ID', onClick: () => window.api.writeClipboard(item.hash) },
      { label: 'Copy Commit Message', onClick: () => window.api.writeClipboard(item.subject) },
    );
  }
  return items;
}

// --- The tab ---

// The narrowest the side panel gets: its header still holds the view switch,
// two actions and the "More Actions" button.
const FILES_TREE_MIN_WIDTH = 180;

export function bindFilesDivider(project: Project, container: HTMLElement): void {
  const handle = container.querySelector('.ws-files-divider') as HTMLElement;
  const storageKey = `project-files-tree-width:${project.id}`;
  const saved = Number(localStorage.getItem(storageKey));
  const resize = (width: number): number => {
    const max = Math.max(0, Math.min(600, container.getBoundingClientRect().width * 0.6));
    const next = Math.round(Math.max(Math.min(FILES_TREE_MIN_WIDTH, max), Math.min(max, width)));
    container.style.setProperty('--files-tree-width', `${next}px`);
    handle.setAttribute('aria-valuenow', String(next));
    return next;
  };
  if (Number.isFinite(saved) && saved > 0) resize(saved);
  let drag: { x: number; width: number } | null = null;
  const firstWidth = (): number => (container.firstElementChild as HTMLElement).getBoundingClientRect().width;
  handle.onpointerdown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.focus();
    drag = { x: event.clientX, width: firstWidth() };
    handle.setPointerCapture(event.pointerId);
    container.classList.add('is-resizing');
  };
  handle.onpointermove = (event) => {
    if (drag) resize(drag.width + event.clientX - drag.x);
  };
  handle.onlostpointercapture = () => {
    if (!drag) return;
    drag = null;
    container.classList.remove('is-resizing');
    localStorage.setItem(storageKey, String(parseFloat(container.style.getPropertyValue('--files-tree-width')) || firstWidth()));
  };
  handle.onkeydown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const width = firstWidth();
    localStorage.setItem(storageKey, String(resize(width + (event.key === 'ArrowLeft' ? -20 : 20))));
  };
}

/** The folders' tabs: the project folder, then each attached folder, the current one active. */
function filesRootTabs(project: Project, current: string): RootTab[] {
  return filesRoots(project).map(r => ({
    path: r.path,
    label: r.label,
    icon: r.kind === 'project' ? env.PICONS.file!(12) : r.kind === 'worktree' ? env.PICONS.branch!(12) : env.PICONS.folder!(12),
    active: r.path === current,
  }));
}

/** The folders' tabs as markup, for the callers that ask for it; the tab is drawn live by FilesTabView. */
export function filesRootTabsHtml(project: Project, current: string): string {
  return rootTabsMarkup(filesRootTabs(project, current));
}

// The side panel's two views, as VS Code's activity bar has them.
const FILES_SIDE_VIEWS = ['explorer', 'search'];

export function filesSideView(project: Project): string {
  const view = filesUi(project).view;
  return FILES_SIDE_VIEWS.includes(view as string) ? view as string : 'explorer';
}

interface HeadActionSpec { act: string; label: string; icon: string; fold?: boolean }

/**
 * The buttons of the side panel's header for a view. `fold` ones go into the
 * "More Actions" menu when the panel is too narrow for all of them (CSS
 * container queries hide them; the menu lists every action).
 */
export function filesHeadActions(view: string): HeadActionSpec[] {
  if (view === 'search') {
    return [
      { act: 'search-refresh', label: 'Refresh', icon: env.PICONS.refresh!(14) },
      { act: 'search-clear', label: 'Clear Search Results', icon: env.PICONS.x!(13), fold: true },
      { act: 'search-collapse', label: 'Collapse All', icon: FICONS.collapse!(14), fold: true },
    ];
  }
  return [
    { act: 'new-file', label: 'New File…', icon: FICONS.newFile!(14) },
    { act: 'new-folder', label: 'New Folder…', icon: FICONS.newFolder!(14) },
    { act: 'refresh', label: 'Refresh Explorer', icon: env.PICONS.refresh!(14), fold: true },
    { act: 'collapse', label: 'Collapse Folders', icon: FICONS.collapse!(14), fold: true },
    { act: 'open', label: 'Open Folder', icon: env.ICONS.folderOpen!(14), fold: true },
  ];
}

/** What the side panel's header shows for a root and a view (its buttons are wired by the tab). */
function filesHeadProps(project: Project, root: string, view: string): FilesHeadProps {
  const isProject = root === project.root;
  const title = view === 'search' ? 'Search' : isProject ? 'Project folder' : env.pathBasename(root);
  const viewButtons = [
    { name: 'explorer', label: `Explorer (${filesKeyHint('⇧⌘E', 'Ctrl+Shift+E')})`, icon: FICONS.explorer!(15), on: view === 'explorer' },
    { name: 'search', label: `Search (${filesKeyHint('⇧⌘F', 'Ctrl+Shift+F')})`, icon: env.PICONS.search!(14), on: view === 'search' },
  ];
  // In the explorer the "•••" menu also holds the selection, so it is always
  // there, right after Collapse Folders; in Search it only gathers what is folded.
  return { viewButtons, title, root, actions: filesHeadActions(view), search: view === 'search', moreIcon: FICONS.more!(14), find: { label: `Go to File (${filesKeyHint('⌘P', 'Ctrl+P')})`, icon: goToFileIcon(14) } };
}

/** The header as markup, for the callers that ask for it; the tab is drawn live by FilesTabView. */
export function filesHeadHtml(project: Project, root: string, view: string): string {
  return `
    <div class="ws-files-head">
      ${filesHeadMarkup(filesHeadProps(project, root, view))}
    </div>`;
}

export function setFilesSideView(project: Project, body: HTMLElement, view: string): boolean {
  if (!FILES_SIDE_VIEWS.includes(view) || filesSideView(project) === view) return false;
  filesUi(project).view = view;
  void renderFilesTab(project, body);
  return true;
}

/** The first mount of a tab's body: the keys its content is drawn with (a new one is a new DOM, as the template was). */
let filesTabDraws = 0;

export async function renderFilesTab(project: Project, body: HTMLElement): Promise<void> {
  body.classList.add('ws-body--files');
  const root = currentFilesRoot(project);
  const isProject = root === project.root;
  const view = filesSideView(project);
  const state = filesState(project, root);
  // The roots of the last draw (tree, Timeline, Search) go with it.
  body.querySelectorAll('#ws-files-list, #ws-timeline, #ws-search').forEach(element => unmountIsland(element, { sync: true }));
  let handlers: Record<string, () => unknown> = {};
  const onAct = (act: string, event: ReactMouseEvent<HTMLElement>): void => {
    if (act === 'more') {
      // The actions the narrow header folded away, then (explorer) the selection.
      // Collapse All and Expand All are always in the explorer's menu, so Collapse is not repeated among the folded ones.
      const head = event.currentTarget.closest('.ws-files-head') as HTMLElement;
      const folded: MenuItemSpec[] = filesHeadActions(view)
        .filter(a => a.fold && (view === 'search' || a.act !== 'collapse') && (head.querySelector(`[data-act="${a.act}"]`) as HTMLElement | null)?.offsetParent === null)
        .map(a => ({ label: a.label, icon: a.icon, onClick: handlers[a.act] }));
      const tree: MenuItemSpec[] = view === 'search' ? [] : [
        { label: 'Expand All', icon: FICONS.expand!(14), onClick: handlers['expand-all'] },
        { label: 'Collapse All', icon: FICONS.collapse!(14), onClick: handlers.collapse },
      ];
      const selection = view === 'search' ? [] : explorerSelectionItems(project, root, body, state);
      const items: MenuItemSpec[] = [];
      for (const part of [folded, tree, selection]) {
        if (!part.length) continue;
        if (items.length) items.push({ sep: true });
        items.push(...part);
      }
      if (items.length) showMenu(items, { anchor: event.currentTarget });
    } else if (handlers[act]) {
      (handlers[act] as (event: Event) => unknown)(event.nativeEvent);
    }
  };
  filesTabDraws += 1;
  mountIsland(body, (
    <FilesTabView
      key={filesTabDraws}
      roots={filesRootTabs(project, root)}
      onRoot={path => {
        if (path === currentFilesRoot(project)) return;
        filesUi(project).root = path;
        renderFilesTab(project, body);
      }}
      view={view} root={root} isProject={isProject}
      head={{
        ...filesHeadProps(project, root, view),
        onView: name => { if (!setFilesSideView(project, body, name) && name === 'search') env.focusFilesSearch(body); },
        onAct,
      }}
    />
  ), { sync: true });
  bindFilesDivider(project, body.querySelector('.ws-files') as HTMLElement);
  handlers = { 'go-to-file': () => goToFile.run?.(project, body), ...(view === 'search' ? env.filesSearchHeadHandlers(project, root, body) : explorerHeadHandlers(project, root, body, state)) };

  // The editors and a diff belong to the page: put back whichever is open.
  const host = body.querySelector('#ws-editor') as HTMLElement;
  const ed = ensureProjectEditor(project.id);
  if (projectDiffView?.projectId === project.id) {
    host.replaceChildren(projectDiffView.el);
  } else if (ed.tabs.tabs.length) {
    host.replaceChildren(ed.host);
    void showProjectEditorTab(ed, (ed.tabs.active || ed.tabs.lastUsed()) as ProjectTab);
  }
  const sideEditor = projectSideEditor;
  if (sideEditor?.projectId === project.id && sideEditor.panel.filePath) {
    const pane = body.querySelector('#ws-editor-side') as HTMLElement;
    pane.hidden = false;
    pane.replaceChildren(sideEditor.host);
    (body.querySelector('.ws-editor-area') as HTMLElement).classList.add('has-side');
  }
  if (view === 'search') {
    env.renderFilesSearch(project, root, body.querySelector('#ws-search'));
  } else {
    const list = body.querySelector('#ws-files-list') as HTMLElement;
    // The empty part of the tree acts on the folder itself.
    list.addEventListener('contextmenu', (event) => {
      if ((event.target as Element).closest('.ws-file-row')) return;
      event.preventDefault();
      showMenu(explorerMenuItems(project, root, null), { x: event.clientX, y: event.clientY });
    });
    list.addEventListener('keydown', (event) => { if (event.target === list) onExplorerKey(event, project, root, null, null); });
    renderTimeline(project, state);
    await renderFileTree(project, list, state);
  }
  const hasEditor = projectDiffView?.projectId === project.id || ed.tabs.tabs.length > 0;
  if (!hasEditor && state.selected && env.selectedProject()?.id === project.id) await openFileInProjectEditor(project, state.selected, { root });
}

export function explorerHeadHandlers(project: Project, root: string, body: ParentNode, state: FilesState): Record<string, () => unknown> {
  const list = () => body.querySelector<HTMLElement>('#ws-files-list');
  return {
    open: async () => {
      const result = await window.api.openPath(root) as { error?: string } | null | undefined;
      if (result?.error) alertOnTarget(result.error);
    },
    refresh: async () => {
      state.cache.clear();
      const el = list();
      if (el) await renderFileTree(project, el, state);
    },
    collapse: async () => {
      state.expanded.clear();
      const el = list();
      if (el) await renderFileTree(project, el, state);
    },
    // Every folder, level by level, without node_modules or .git, up to a limit (file-selection.js).
    'expand-all': async () => {
      const folders = await FileSelection.collectFolders(rel => listProjectDir(project, state, rel));
      state.expanded = new Set(folders);
      const el = list();
      if (el) await renderFileTree(project, el, state);
    },
    'new-file': () => explorerNewEntry(project, root, selectedFolderOf(state), 'file'),
    'new-folder': () => explorerNewEntry(project, root, selectedFolderOf(state), 'folder'),
  };
}

/** Where the toolbar's New File puts it: the selected folder, or the selected file's folder. */
export function selectedFolderOf(state: FilesState): string {
  const rel = state.selected;
  if (!rel) return '';
  const entries = state.cache.get(parentRelative(rel))?.entries || [];
  const entry = entries.find(e => e.relativePath === rel);
  return entry?.type === 'directory' ? rel : parentRelative(rel);
}

// The constants other files read.
export { FILES_LIST_TTL_MS, FILES_HIDDEN, FILES_VIEW_MAX_AGE_MS, PROJECT_OWN_FILES, FILES_TREE_MIN_WIDTH, FILES_SIDE_VIEWS, OPEN_WITH_RECENT_KEY, projectEditors, chatPrefills };
