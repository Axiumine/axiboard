// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Files tab (sidebar) ---
// The agent files (main.js get-memories), the files opened by dropping them on
// the sidebar (files-drop.js; main.js get-opened-files) and the pinned ones,
// in the sections files-list.ts decides. A file opens in the main area's
// editor, a tab for each (editor-tabs.ts), or in a window of its own (main.js
// openFileWindow). Ctrl/Cmd+click and Shift+click select several rows, to open
// them together. A project's group can be pinned above the others, in an order
// of the user's; a file pinned with its star stays in its project's group,
// ahead of the others. The files with unsaved changes (file-drafts.js), wherever
// they were edited, are listed first, and the sidebar's tab shows a dot. A file
// open in any editor (a project's Files tab, a session's panel, this one) is
// listed too, until it is closed, from here or there.
//
// Was files-view.js. The page's globals it reads are in page.ts (read when
// called). The list is FilesList.tsx, mounted into #memory-content each time
// the tab draws, the selection or the file in the editor changes, or a group
// folds; this controller keeps the state and the calls to the main process.
import { mountIsland } from '../../app/mount';
import { listChanges } from './files-changes';
import { activeFile, applyFileAction, errorMessage, openInEditor, openInWindow, restoreEditor } from './files-editor';
import type { EditorEnv, Location } from './files-editor';
import { buildGroups } from './files-groups';
import { FILES_ICONS, fileMenu, projectMenu, selectionMenu } from './files-menus';
import type { FileMenuContext, MenuIcons } from './files-menus';
import { FilesList } from './FilesList';
import type { FilesListActions, FilesListHelpers, GroupModel, FilesListView, ProjectGroup, RowKind, RowModel } from './FilesList';
import {
  buildFilesSections, filesSectionsEmpty, knownOpened, loadFilesFilter, saveFilesFilter, selectionAfterClick,
} from './files-list';
import type { AgentFiles, FileEntry, FilesFilter, OpenedFiles } from './files-list';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { page } from './page';
import type { MenuPosition } from './page';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { byIdInPage, queryInPage } from '../sidebar/owner-document';
import { countOpenFiles, followEditorFiles, openFilesSignature } from './open-files';
import type { OpenEditorFile } from './open-files';
import { draftsSignature, fileBaseName, lookAgain, unsavedFile, type Draft } from './not-answering';
import type { AddedFilesAnswer } from '../../../common/ipc/files-answers';
import type { FileActionChange } from '../viewer/file-actions';

/** The bits of window.api this file calls whose answers it reads. */
/** What the list shows, drawn again when the selection, the marked file or a fold changes. */
let filesView: FilesListView | null = null;
let shownGroups: GroupModel[] = [];
const setView = (next: FilesListView): void => { filesView = next; shownGroups = next.groups; };
let cachedMemoryData: AgentFiles = { global: { files: [] }, projects: [] };
let cachedOpenedFiles = knownOpened({ opened: [], pinned: [] });
// The rows selected to be opened together, and the last one clicked.
let filesSelection = new Set<string>();
let filesSelectionAnchor: string | null = null;
// The open files the list was last drawn with.
let filesDrawnOpen = '';
let filesOpenSyncTimer: ReturnType<typeof setTimeout> | undefined;
let filesFilter: FilesFilter | null = null;
// The paths the search in the field found, or null without a search.
let filesMatchIds: Set<string> | null = null;
// The files with unsaved changes: [{ filePath, updatedAt, exists }].
let cachedDrafts: Draft[] = [];
let draftsReloadTimer: ReturnType<typeof setTimeout> | undefined;
/** The filter last chosen; read from storage the first time it is needed. */
const currentFilter = (): FilesFilter => (filesFilter ??= loadFilesFilter(localStorage));
const memoryCollapsedState = new Map<string, boolean>();
const PINNED_FILE_TYPE = 'application/x-axiboard-pinned-file';
const PINNED_PROJECT_TYPE = 'application/x-axiboard-pinned-files-project';
const FILES_TABS_KEY = 'editorTabs:files';

const content = (): HTMLElement => page.el('memory-content');
const filterSelect = (): HTMLSelectElement | null => byIdInPage<HTMLSelectElement>('files-filter-select');
/** The memory tab of the sidebar. */
const memoryTab = (): HTMLElement | null => queryInPage<HTMLElement>('.sidebar-tab[data-tab="memory"]');

function isAgentFilePath(filePath: string): boolean {
  const data = cachedMemoryData;
  return [...(data.global?.files ?? []), ...(data.projects ?? []).flatMap(p => p.files)].some(f => f.filePath === filePath);
}

// --- Loading and drawing ---

/** Load both lists and draw the tab. A new visit starts without a search. */
export async function loadFiles({ keepSearch = false }: { keepSearch?: boolean } = {}): Promise<void> {
  if (!keepSearch) filesMatchIds = null;
  // A draft's file that did not answer is looked up again too; the tab does not wait for it.
  if (cachedDrafts.some(draft => draft.unreachable)) void loadDrafts();
  const [memories, opened] = await Promise.all([
    window.api.getMemories().catch(() => null),
    window.api.getOpenedFiles().catch(() => null),
  ]);
  if (memories) cachedMemoryData = memories;
  if (opened) cachedOpenedFiles = knownOpened(opened);
  countOpenFiles(cachedOpenedFiles.opened.map(f => f.filePath));
  renderFiles(filesMatchIds);
}

/** The opened and pinned files as main.js returned them after a change. */
function applyOpenedFiles(state: OpenedFiles | null | undefined): void {
  if (!state || !Array.isArray(state.opened) || !Array.isArray(state.pinned)) return;
  cachedOpenedFiles = knownOpened(state);
  countOpenFiles(state.opened.map(f => f.filePath));
  if (page.activeTab() === 'memory') renderFiles(filesMatchIds);
}

// Changes to the list (files-changes.ts).
const { toggleFilePinned, moveFilePinned, toggleProjectPinned, moveProjectPinned, removeFileFromList } = listChanges(applyOpenedFiles, isPinnedFilePath);

function setFilesFilter(value: string): void {
  saveFilesFilter(localStorage, value);
  filesFilter = loadFilesFilter(localStorage);
  syncFilesFilterSelect();
  if (page.activeTab() === 'memory') renderFiles(filesMatchIds);
}

function syncFilesFilterSelect(): void {
  const select = filterSelect();
  if (!select) return;
  select.value = currentFilter();
  select.classList.toggle('is-on', currentFilter() !== 'all');
}

function filesEmptyText(matchIds: Set<string> | null): string {
  if (matchIds) return 'No files match the search.';
  if (currentFilter() === 'agents') return 'No agent files found.';
  if (currentFilter() === 'opened') return 'No opened files. Open one in a project, or drop a file on the sidebar.';
  return 'No files yet. Drop a file on the sidebar to open it.';
}

// --- The open files ---

interface EditorSource {
  key: string;
  projectId: string | number | null;
}

/** Where the editors remember what they have open: the projects', the sessions', this tab's. */
function openEditorSources(): EditorSource[] {
  const sources: EditorSource[] = [];
  for (const project of page.projects()) {
    for (const projectWindow of [false, true]) {
      sources.push({ key: page.projectEditorStorageKey(project.id, projectWindow), projectId: project.id });
    }
  }
  // The sessions loaded in this window: those of earlier days keep their tabs unseen.
  for (const sessionId of new Set([...page.sessionIds(), ...page.filePanelIds()])) {
    sources.push({ key: page.fileTabsKey(sessionId), projectId: null });
  }
  sources.push({ key: FILES_TABS_KEY, projectId: null });
  return sources;
}

/** Every file with a tab somewhere, once, with the project whose Files tab holds it. */
function openEditorFiles(): OpenEditorFile[] {
  const byPath = new Map<string, OpenEditorFile>();
  for (const { key, projectId } of openEditorSources()) {
    for (const { path, data } of page.storedEditorTabs(key)) {
      if (!byPath.has(path)) byPath.set(path, { filePath: path, projectId: data?.projectId ?? projectId });
    }
  }
  return [...byPath.values()];
}

/** Draw the list again, once, when what is open is no longer what it shows. */
function syncFilesOpenList(): void {
  clearTimeout(filesOpenSyncTimer);
  filesOpenSyncTimer = setTimeout(() => {
    countOpenFiles();
    if (page.activeTab() === 'memory' && openFilesSignature(openEditorFiles()) !== filesDrawnOpen) renderFiles(filesMatchIds);
  }, 0);
}

/**
 * Close a file the list holds as open: in every editor, then off the dropped
 * ones. Off that list a pinned file is unpinned too, so it asks first.
 */
async function closeListedFile(filePath: string, { confirmed = false }: { confirmed?: boolean } = {}): Promise<void> {
  if (!(await page.closeFileInEditors(filePath, openEditorSources().map(source => source.key)))) return;
  if (cachedOpenedFiles.opened.some(f => f.filePath === filePath)) await removeFileFromList(filePath, { confirmed });
  renderFiles(filesMatchIds);
}

/** Draw the tab, narrowed to `matchIds` (the paths a search found) when given. */
export function renderFiles(matchIds: Set<string> | null = null): void {
  filesMatchIds = matchIds;
  const open = openEditorFiles();
  filesDrawnOpen = openFilesSignature(open);
  const sections = buildFilesSections({
    agents: cachedMemoryData, opened: cachedOpenedFiles, filter: currentFilter(), matchIds,
    open, projects: page.projects(), query: matchIds ? page.searchValue() : '',
  });
  // A search shows what it found; otherwise the unsaved files come first.
  const unsaved = matchIds ? [] : cachedDrafts;
  if (filesSectionsEmpty(sections) && !unsaved.length) {
    filesSelection.clear();
    setView({ empty: filesEmptyText(matchIds), groups: [] });
    paintFiles();
    return;
  }
  const groups = buildGroups({
    sections,
    unsaved: unsaved.map(unsavedRow),
    openedPaths: new Set(cachedOpenedFiles.opened.map(f => f.filePath)),
    openPaths: new Set(open.map(f => f.filePath)),
    isAgent: isAgentFilePath,
    isPinned: isPinnedFilePath,
    pinType: PINNED_FILE_TYPE,
  });
  setView({ empty: null, groups });
  pruneFilesSelection();
  paintFiles();
}

/** The list as it is now: the groups last drawn, the selection, the file in the editor, the folds. */
function paintFiles(): void {
  if (!filesView) return;
  mountIsland(content(), (
    <FilesList
      view={filesView}
      selection={filesSelection}
      active={activeFile()}
      collapsed={memoryCollapsedState}
      helpers={filesListHelpers}
      actions={filesListActions}
    />
  ), { sync: true });
}

const filesListHelpers: FilesListHelpers = {
  starIconSvg: (on, size) => page.starIconSvg(on, size),
  fileIconHtml: name => page.fileIconHtml(name),
  scheduleIcon: size => page.icons().schedule(size),
  closeIcon: size => FILES_ICONS.x(size),
  formatDate: date => page.formatDate(date),
};

const menuIcons: MenuIcons = {
  star: on => page.starIconSvg(on, 14),
  popOut: () => page.icons().popOut(14),
  folderOpen: () => page.icons().folderOpen(14),
};

function showProjectGroupMenu(group: ProjectGroup, position: MenuPosition): void {
  page.showContextMenu(projectMenu(group, {
    icons: menuIcons,
    pinnedProjects: cachedOpenedFiles.pinnedProjects,
    togglePinned: toggleProjectPinned,
    move: moveProjectPinned,
  }), position);
}

/** A file with unsaved changes: opening it shows them, also when the file itself is gone. */
function unsavedRow(draft: Draft): RowModel {
  const { filePath } = draft;
  return { ...unsavedFile(draft), kind: { agent: isAgentFilePath(filePath), opened: false, pinned: isPinnedFilePath(filePath) } };
}

/** A click on a row: select with Ctrl/Cmd or Shift, else open it (or offer to remove it when it is gone). */
function clickFileRow({ file, kind }: RowModel, groupKey: string, e: ReactMouseEvent<HTMLElement>): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey) { selectFileRow(file.filePath, groupKey, e.shiftKey); return; }
  clearFilesSelection();
  filesSelectionAnchor = file.filePath;
  if (file.unreachable) { whenReached(file.filePath, row => clickFileRow(row, groupKey, e), groupKey); return; }
  if (file.exists === false) { void offerRemoveMissing(file, { opened: kind.opened, pinned: kind.pinned, listed: kind.listed }); return; }
  void openFileHere(file.filePath);
}

/** A row that did not answer, looked up again: `then` with it, as it is now, once it answers. */
function whenReached(filePath: string, then: (row: RowModel) => unknown, groupKey?: string): void {
  const reload = (): Promise<unknown> => Promise.all([loadFiles({ keepSearch: true }), loadDrafts()]);
  void lookAgain(filePath, { reload, groups: () => shownGroups }, groupKey).then(row => row && then(row));
}

function contextFileRow({ file, kind }: RowModel, e: ReactMouseEvent<HTMLElement>): void {
  const position = { x: e.clientX, y: e.clientY };
  if (filesSelection.size > 1 && filesSelection.has(file.filePath)) showSelectionMenu(position);
  else showFileMenu(file, { ...kind, missing: file.exists === false }, position);
}

/** What the rows of the list do, for FilesList. */
const filesListActions: FilesListActions = {
  clickRow: clickFileRow,
  contextRow: contextFileRow,
  toggleFilePinned: (filePath, pinned) => { void toggleFilePinned(filePath, pinned); },
  closeListed: (filePath) => { void closeListedFile(filePath); },
  removeFromList: (filePath) => { void removeFileFromList(filePath); },
  toggleProjectPinned: (key, pinned) => { void toggleProjectPinned(key, pinned); },
  contextProject: showProjectGroupMenu,
  toggleGroup: (key) => {
    memoryCollapsedState.set(key, memoryCollapsedState.get(key) !== true);
    paintFiles();
  },
  fileDrag: pins => ({ type: pins.type, ids: () => cachedOpenedFiles.pinned.map(f => f.filePath), move: moveFilePinned }),
  projectDrag: () => ({ type: PINNED_PROJECT_TYPE, ids: () => cachedOpenedFiles.pinnedProjects, move: moveProjectPinned }),
  openSelected: () => { void openSelectedFiles('here'); },
  clearSelection: clearFilesSelection,
};

// --- Files with unsaved changes ---

async function loadDrafts(): Promise<void> {
  const drafts = await window.api.listDrafts().catch(() => null);
  if (!Array.isArray(drafts)) return;
  const changed = draftsSignature(drafts) !== draftsSignature(cachedDrafts);
  cachedDrafts = drafts;
  memoryTab()?.classList.toggle('has-unsaved', drafts.length > 0);
  if (changed && page.activeTab() === 'memory') renderFiles(filesMatchIds);
}

async function offerRemoveMissing(file: FileEntry, { opened, pinned, listed }: { opened: boolean; pinned: boolean; listed?: boolean }): Promise<void> {
  if (!opened && !pinned) return;
  const what = !opened ? 'Unpin it?'
    : pinned ? 'It is pinned. Are you sure you want to remove it from the list?'
    : 'Remove it from the list?';
  if (!confirmOnTarget(`${file.filename} is no longer at\n${file.filePath}\n\n${what}`)) return;
  if (listed) await closeListedFile(file.filePath, { confirmed: true });
  else if (opened) await removeFileFromList(file.filePath, { confirmed: true });
  if (!opened) await toggleFilePinned(file.filePath, false);
}

/** What the items of a file's menu do. */
function fileMenuContext(): FileMenuContext {
  return {
    icons: menuIcons,
    platform: window.api.platform,
    pinnedPaths: () => cachedOpenedFiles.pinned.map(f => f.filePath),
    openHere: openFileHere,
    openInWindow: openFileInWindow,
    whenReached: (filePath, then) => { whenReached(filePath, then); },
    togglePinned: toggleFilePinned,
    movePinned: moveFilePinned,
    reveal: filePath => window.api.revealFile(filePath),
    close: closeListedFile,
    removeFromList: removeFileFromList,
  };
}

function showFileMenu(file: FileEntry, kind: RowKind & { missing: boolean }, position: MenuPosition): void {
  page.showContextMenu(fileMenu(file, kind, fileMenuContext()), position);
}

// --- Several files at once ---

/** The paths in the order their rows show, each once: of one group, or of the whole list. */
function shownFilePaths(groupKey?: string): string[] {
  const groups = shownGroups.filter(group => groupKey === undefined || group.key === groupKey);
  return [...new Set(groups.flatMap(group => group.rows.map(row => row.file.filePath)))];
}

function selectFileRow(filePath: string, groupKey: string, range: boolean): void {
  // A file can show in its project and under Opened: a range stays in the group clicked when it can.
  const inGroup = range && filesSelectionAnchor !== null && shownFilePaths(groupKey).includes(filesSelectionAnchor);
  const next = selectionAfterClick({
    selected: filesSelection, order: shownFilePaths(inGroup ? groupKey : undefined),
    anchor: filesSelectionAnchor, clicked: filePath, range,
  });
  filesSelection = next.selected;
  filesSelectionAnchor = next.anchor;
  pruneFilesSelection();
  paintFiles();
}

function clearFilesSelection(): void {
  if (!filesSelection.size) return;
  filesSelection = new Set();
  paintFiles();
}

/** Keep only the selected files the list still shows. */
function pruneFilesSelection(): void {
  const shown = new Set(shownFilePaths());
  filesSelection = new Set([...filesSelection].filter(filePath => shown.has(filePath)));
}

function showSelectionMenu(position: MenuPosition): void {
  page.showContextMenu(selectionMenu(filesSelection.size, { icons: menuIcons, open: openSelectedFiles, clear: clearFilesSelection }), position);
}

/** Every selected file still there, in the order of the rows, in tabs or in windows. */
async function openSelectedFiles(target: 'here' | 'window'): Promise<void> {
  const missing = new Set(shownGroups.flatMap(group => group.rows.filter(row => row.file.exists === false).map(row => row.file.filePath)));
  const paths = shownFilePaths().filter(filePath => filesSelection.has(filePath) && !missing.has(filePath));
  clearFilesSelection();
  await openSeveral(paths, target);
}

/** Each in a tab, the first one in front; or each in a window of its own. */
async function openSeveral(paths: string[], target: string): Promise<void> {
  if (target === 'window') {
    for (const filePath of paths) await openFileInWindow(filePath);
    return;
  }
  for (const filePath of paths) await openFileHere(filePath);
  if (paths.length > 1) await openFileHere(paths[0]);
}

function isPinnedFilePath(filePath: string): boolean {
  return cachedOpenedFiles.pinned.some(f => f.filePath === filePath);
}

// --- Opening a file (files-editor.ts) ---

const editorEnv: EditorEnv = {
  // Read when asked for: page.ts is in an import cycle with this module, which may load first.
  get page() { return page; },
  storageKey: FILES_TABS_KEY,
  paint: paintFiles,
  isAgentFile: isAgentFilePath,
};

/** The files open when the app last closed, back in the main area when nothing else is in it. */
export function restoreFilesEditor(): void {
  restoreEditor(editorEnv);
}

/**
 * Show the file in the main area's editor, in its own tab, at { line, column }
 * when given. Resolves to the tab's viewer, or null when the file cannot be shown.
 */
export function openFileHere(filePath: string, at?: Location): Promise<unknown> {
  return openInEditor(editorEnv, filePath, at);
}

/** After a file action of an explorer: the tabs follow it. */
export function applyFilesViewFileAction(change: FileActionChange): Promise<void> {
  return applyFileAction(editorEnv, change);
}

export function openFileInWindow(filePath: string): Promise<void> {
  return openInWindow(filePath);
}

/**
 * Files dropped on the sidebar (files-drop.js): into the list, then each in a
 * tab of the Files tab's editor (`here`) or in a window of its own (`window`).
 */
export async function openDroppedFiles(paths: string[], target: string): Promise<void> {
  if (!paths.length) return;
  let result: AddedFilesAnswer;
  try { result = await window.api.addOpenedFiles(paths); } catch (err) { alertOnTarget(errorMessage(err) || 'Could not open the files.'); return; }
  if (!result) return;
  applyOpenedFiles(result);
  if (result.rejected?.length) {
    const lines = result.rejected.map(r => `${fileBaseName(r.filePath)}: ${r.reason}`);
    alertOnTarget(`${lines.length === 1 ? 'This item' : 'These items'} could not be opened:\n\n${lines.join('\n')}`);
  }
  const files = result.added || [];
  if (!files.length) return;

  // Open here: the Files tab, with the file in sight.
  if (target !== 'window') {
    if (currentFilter() === 'agents') setFilesFilter('all');
    if (page.activeTab() !== 'memory') memoryTab()?.click();
    else renderFiles(filesMatchIds);
  }
  await openSeveral(files, target);
}

/**
 * The tab's own starting up, as the top of files-view.js did when it loaded:
 * the saved filter in the combo, and the listeners that keep the list and the
 * sidebar's dot in step. Run when the page's body is parsed.
 */
export function initFilesView(): void {
  const select = filterSelect();
  if (select) {
    syncFilesFilterSelect();
    select.addEventListener('change', () => setFilesFilter(select.value));
  }
  // A project window has no sidebar to list them in (project-window.js).
  // window.api?: the islands entry's own test runs this with no preload (a page always has one).
  if (typeof window.api?.listDrafts === 'function' && !page.inProjectWindow()) {
    window.addEventListener('viewer-drafts-changed', () => {
      clearTimeout(draftsReloadTimer);
      draftsReloadTimer = setTimeout(loadDrafts, 500);
    });
    // The scripts after this one declare what drawing the list needs.
    setTimeout(loadDrafts, 0);
    // Files opened or closed in this window's editors, or in a project's window.
    followEditorFiles(openEditorFiles);
    window.addEventListener('editor-tabs-changed', syncFilesOpenList);
    window.addEventListener('storage', (event) => {
      if (event.key?.startsWith('editorTabs:')) syncFilesOpenList();
    });
  }
}
