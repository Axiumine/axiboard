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
import { FilesList } from './FilesList';
import type { FilesListActions, FilesListHelpers, GroupModel, FilesListView, Pins, ProjectGroup, RowKind, RowModel } from './FilesList';
import {
  buildFilesSections, filesSectionsEmpty, knownOpened, loadFilesFilter, pinnedShownStep, saveFilesFilter,
  selectionAfterClick,
} from './files-list';
import type { AgentFiles, FileEntry, FilesFilter, FilesGroup, OpenedFiles } from './files-list';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { page } from './page';
import type { EditorTab, EditorTabsHandle, FileRead, MenuItem, MenuPosition } from './page';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { byIdInPage, queryInPage } from '../sidebar/owner-document';
import { countOpenFiles, followEditorFiles, openFilesSignature } from './open-files';
import type { OpenEditorFile } from './open-files';
import { draftsSignature, fileBaseName, lookAgain, unsavedFile, type Draft } from './not-answering';

/** The bits of window.api this file calls whose answers it reads. */
interface OpenedChange extends OpenedFiles {
  added?: string[];
  rejected?: { filePath: string; reason: string }[];
}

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
let currentMemoryFilePath: string | null = null;
let filesOpenRequest = 0;
let filesEditorTabs: EditorTabsHandle | null = null;
// The files with unsaved changes: [{ filePath, updatedAt, exists }].
let cachedDrafts: Draft[] = [];
let draftsReloadTimer: ReturnType<typeof setTimeout> | undefined;
/** The filter last chosen; read from storage the first time it is needed. */
const currentFilter = (): FilesFilter => (filesFilter ??= loadFilesFilter(localStorage));
const memoryCollapsedState = new Map<string, boolean>();
const PINNED_FILE_TYPE = 'application/x-axiboard-pinned-file';
const PINNED_PROJECT_TYPE = 'application/x-axiboard-pinned-files-project';
const FILES_TABS_KEY = 'editorTabs:files';

const SVG_OPEN = '<svg width="SIZE" height="SIZE" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
const filesIcon = (paths: string, size: number): string => `${SVG_OPEN.replaceAll('SIZE', String(size))}${paths}</svg>`;
const FILES_ICONS = {
  x: (s = 14): string => filesIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', s),
  up: (s = 14): string => filesIcon('<path d="m18 15-6-6-6 6"/>', s),
  down: (s = 14): string => filesIcon('<path d="m6 9 6 6 6-6"/>', s),
  here: (s = 14): string => filesIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>', s),
};

const content = (): HTMLElement => page.el('memory-content');
const filterSelect = (): HTMLSelectElement | null => byIdInPage<HTMLSelectElement>('files-filter-select');
/** The memory tab of the sidebar. */
const memoryTab = (): Element | null => queryInPage('.sidebar-tab[data-tab="memory"]');

function isAgentFilePath(filePath: string): boolean {
  const data = cachedMemoryData;
  return [...(data.global?.files ?? []), ...(data.projects ?? []).flatMap(p => p.files)].some(f => f.filePath === filePath);
}

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : '');

// --- Loading and drawing ---

/** Load both lists and draw the tab. A new visit starts without a search. */
export async function loadFiles({ keepSearch = false }: { keepSearch?: boolean } = {}): Promise<void> {
  if (!keepSearch) filesMatchIds = null;
  // A draft's file that did not answer is looked up again too; the tab does not wait for it.
  if (cachedDrafts.some(draft => draft.unreachable)) void loadDrafts();
  const [memories, opened] = await Promise.all([
    (window.api.getMemories() as Promise<AgentFiles | null>).catch(() => null),
    (window.api.getOpenedFiles() as Promise<OpenedFiles | null>).catch(() => null),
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
  const groups: GroupModel[] = [];
  const openedPaths = new Set(cachedOpenedFiles.opened.map(f => f.filePath));
  if (unsaved.length) {
    groups.push({ key: '__unsaved__', label: 'Unsaved changes', className: 'files-unsaved-group', project: null, rows: unsaved.map(unsavedRow) });
  }
  // "Opened files" lists open files in its groups; the other filters under Opened only.
  const openView = sections.filter === 'opened';
  const openPaths = new Set(open.map(f => f.filePath));
  const isOpen = (filePath: string): boolean => openPaths.has(filePath) || openedPaths.has(filePath);
  let sortables = 0;
  // The rows of one group: its pinned ones are ordered among themselves.
  const groupRows = (files: FileEntry[], { listed = (filePath: string): boolean => openView && isOpen(filePath) }: { listed?: (filePath: string) => boolean } = {}): RowModel[] => {
    const pins: Pins = { type: `${PINNED_FILE_TYPE}-${sortables++}`, paths: files.map(f => f.filePath).filter(isPinnedFilePath) };
    return files.map(file => ({
      file,
      kind: {
        agent: isAgentFilePath(file.filePath), opened: openedPaths.has(file.filePath),
        pinned: isPinnedFilePath(file.filePath), listed: listed(file.filePath), pins,
      },
    }));
  };
  if (sections.pinned.length) {
    groups.push({ key: '__pinned__', label: 'Pinned', className: 'files-pinned-group', project: null, rows: groupRows(sections.pinned) });
  }
  const shownPinned = sections.pinnedGroups.map(g => g.pinKey as string);
  const projectGroup = (group: FilesGroup, pinned: boolean): GroupModel => ({
    key: group.key, label: group.label, className: '', rows: groupRows(group.files),
    project: group.pinKey ? { key: group.pinKey, pinned, shownPinned } : null,
  });
  for (const group of sections.pinnedGroups) groups.push(projectGroup(group, true));
  if (sections.opened.length) {
    groups.push({ key: '__opened__', label: 'Opened', className: '', project: null, rows: groupRows(sections.opened, { listed: () => true }) });
  }
  for (const group of sections.groups) groups.push(projectGroup(group, false));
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
      active={currentMemoryFilePath}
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

function showProjectGroupMenu({ key, pinned, shownPinned }: ProjectGroup, position: MenuPosition): void {
  const items: MenuItem[] = [
    { label: pinned ? 'Unpin project' : 'Pin project to the top', icon: page.starIconSvg(!pinned, 14), onClick: () => toggleProjectPinned(key, !pinned) },
  ];
  if (pinned) {
    const all = cachedOpenedFiles.pinnedProjects;
    const up = pinnedShownStep(all, shownPinned, key, -1);
    const down = pinnedShownStep(all, shownPinned, key, 1);
    items.push(
      { label: 'Move up', icon: FILES_ICONS.up(14), disabled: up === null, onClick: () => moveProjectPinned(key, up) },
      { label: 'Move down', icon: FILES_ICONS.down(14), disabled: down === null, onClick: () => moveProjectPinned(key, down) },
    );
  }
  page.showContextMenu(items, position);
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
  const drafts = await (window.api.listDrafts() as Promise<Draft[] | null>).catch(() => null);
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

function showFileMenu(file: FileEntry, { opened, pinned, missing, listed, pins }: RowKind & { missing: boolean }, position: MenuPosition): void {
  const revealLabel = window.api.platform === 'darwin' ? 'Reveal in Finder'
    : window.api.platform === 'win32' ? 'Show in Explorer' : 'Show in folder';
  // One that did not answer is looked up again first: opened as it is, it could hang the app.
  const gone = missing && !file.unreachable;
  const opens = (open: (filePath: string) => unknown) => (): unknown => (file.unreachable ? whenReached(file.filePath, () => open(file.filePath)) : open(file.filePath));
  const items: MenuItem[] = [
    { label: 'Open here', icon: FILES_ICONS.here(14), disabled: gone, onClick: opens(openFileHere) },
    { label: 'Open in new window', icon: page.icons().popOut(14), disabled: gone, onClick: opens(openFileInWindow) },
    { sep: true },
    { label: pinned ? 'Unpin' : 'Pin to the top', icon: page.starIconSvg(!pinned, 14), onClick: () => toggleFilePinned(file.filePath, !pinned) },
  ];
  if (pinned && pins) {
    const all = cachedOpenedFiles.pinned.map(f => f.filePath);
    const up = pinnedShownStep(all, pins.paths, file.filePath, -1);
    const down = pinnedShownStep(all, pins.paths, file.filePath, 1);
    items.push(
      { label: 'Move up', icon: FILES_ICONS.up(14), disabled: up === null, onClick: () => moveFilePinned(file.filePath, up) },
      { label: 'Move down', icon: FILES_ICONS.down(14), disabled: down === null, onClick: () => moveFilePinned(file.filePath, down) },
    );
  }
  items.push({ sep: true }, { label: revealLabel, icon: page.icons().folderOpen(14), disabled: missing, onClick: () => window.api.revealFile(file.filePath) });
  if (listed) items.push({ label: 'Close', icon: FILES_ICONS.x(14), onClick: () => closeListedFile(file.filePath) });
  else if (opened) items.push({ label: 'Remove from list', icon: FILES_ICONS.x(14), danger: true, onClick: () => removeFileFromList(file.filePath) });
  page.showContextMenu(items, position);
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
  const count = filesSelection.size;
  page.showContextMenu([
    { label: `Open ${count} files here`, icon: FILES_ICONS.here(14), onClick: () => openSelectedFiles('here') },
    { label: `Open ${count} files in new windows`, icon: page.icons().popOut(14), onClick: () => openSelectedFiles('window') },
    { sep: true },
    { label: 'Clear selection', icon: FILES_ICONS.x(14), onClick: clearFilesSelection },
  ], position);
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

// --- Changes to the list ---

async function toggleFilePinned(filePath: string, pinned: boolean): Promise<void> {
  try { applyOpenedFiles(await window.api.setFilePinned(filePath, pinned) as OpenedFiles); }
  catch (err) { alertOnTarget(errorMessage(err) || 'Could not change the pin.'); }
}

async function moveFilePinned(filePath: string, toIndex: number | null | undefined): Promise<void> {
  if (toIndex === null || toIndex === undefined) return;
  try { applyOpenedFiles(await window.api.movePinnedFile(filePath, toIndex) as OpenedFiles); }
  catch (err) { alertOnTarget(errorMessage(err) || 'Could not move the file.'); }
}

function isPinnedFilePath(filePath: string): boolean {
  return cachedOpenedFiles.pinned.some(f => f.filePath === filePath);
}

async function toggleProjectPinned(key: string, pinned: boolean): Promise<void> {
  try { applyOpenedFiles(await window.api.setFilesProjectPinned(key, pinned) as OpenedFiles); }
  catch (err) { alertOnTarget(errorMessage(err) || 'Could not change the pin.'); }
}

async function moveProjectPinned(key: string, toIndex: number | null | undefined): Promise<void> {
  if (toIndex === null || toIndex === undefined) return;
  try { applyOpenedFiles(await window.api.movePinnedFilesProject(key, toIndex) as OpenedFiles); }
  catch (err) { alertOnTarget(errorMessage(err) || 'Could not move the project.'); }
}

/**
 * As if the file had never been opened in the app. The file itself stays where
 * it is. A pinned file is unpinned too, so it asks first, unless the caller
 * already did (`confirmed`).
 */
async function removeFileFromList(filePath: string, { confirmed = false }: { confirmed?: boolean } = {}): Promise<void> {
  if (!confirmed && isPinnedFilePath(filePath)
    && !confirmOnTarget(`“${fileBaseName(filePath)}” is pinned. Are you sure you want to remove it from the list?\n\nIt is unpinned too. The file itself stays on disk.`)) return;
  try { applyOpenedFiles(await window.api.removeOpenedFile(filePath) as OpenedFiles); }
  catch (err) { alertOnTarget(errorMessage(err) || 'Could not remove the file from the list.'); }
}

// --- Opening a file ---

/** Mark every row of the file; returns the one to scroll to: one in sight, else the first. */
function markActiveFile(filePath: string): HTMLElement | null {
  currentMemoryFilePath = filePath;
  paintFiles();
  const memoryContent = content();
  const rows = [...memoryContent.querySelectorAll<HTMLElement>(`.memory-item[data-filepath="${CSS.escape(filePath)}"]`)];
  const view = memoryContent.getBoundingClientRect();
  return rows.find((row) => {
    const rect = row.getBoundingClientRect();
    return rect.height > 0 && rect.top >= view.top && rect.bottom <= view.bottom;
  }) || rows[0] || null;
}

/** The files open when the app last closed, back in the main area when nothing else is in it. */
export function restoreFilesEditor(): void {
  if (page.el('placeholder').style.display === 'none' || !localStorage.getItem(FILES_TABS_KEY)) return;
  const tab = ensureFilesEditor().lastUsed();
  if (tab) void openFileHere(tab.path);
}

function ensureFilesEditor(): EditorTabsHandle {
  if (filesEditorTabs) return filesEditorTabs;
  filesEditorTabs = page.newEditorTabs(page.el('memory-viewer'), {
    storageKey: FILES_TABS_KEY,
    createPanel: (element, tab, shared) => page.newViewerPanel(element, {
      ...shared,
      copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true,
      onSave: (filePath, text, options) => saveFilesViewFile(filePath, text, options),
      onPopOut: () => popOutCurrentFile(tab.panel),
      // Go to Definition into another file: in a tab of its own.
      openFile: (filePath, at) => openFileHere(filePath, at),
    }),
    onSelect: (tab) => openFileHere(tab.path),
    projectName: (tab) => page.editorProjectName(tab.path),
    onActivate: (tab) => {
      currentMemoryFilePath = tab?.path || null;
      paintFiles();
    },
    // The last file closed: nothing left to show here.
    onEmpty: () => {
      const viewer = page.el('memory-viewer');
      if (viewer.style.display === 'none') return;
      viewer.style.display = 'none';
      page.el('placeholder').style.display = '';
    },
  });
  return filesEditorTabs;
}

/** The main area's editor in sight. */
function showFilesViewer(): void {
  page.hideProjectChrome();
  page.el('placeholder').style.display = 'none';
  page.el('terminal-area').style.display = 'none';
  page.el('plan-viewer').style.display = 'none';
  page.el('stats-viewer').style.display = 'none';
  page.el('settings-viewer').style.display = 'none';
  page.el('process-viewer').style.display = 'none';
  // The message history sits over this viewer when it stays shown (and takes its Cmd+F).
  page.el('jsonl-viewer').style.display = 'none';
  page.el('memory-viewer').style.display = 'flex';
}

/**
 * Show the file in the main area's editor, whatever its kind (text, image,
 * PDF…), in its own tab, at { line, column } when given. Resolves to the tab's
 * viewer, or null when the file cannot be shown.
 */
export async function openFileHere(filePath: string, { line, column }: { line?: number; column?: number } = {}): Promise<unknown> {
  const tabs = ensureFilesEditor();
  const request = ++filesOpenRequest;
  let tab = tabs.find(filePath);
  // A file already open keeps its tab, with whatever is typed in it.
  if (!tab?.loaded) {
    let result: FileRead;
    try { result = (await window.api.readFileForPanel(filePath)) as FileRead; } catch (err) { result = { ok: false, error: errorMessage(err) }; }
    if (request !== filesOpenRequest) return null;
    tab = tabs.find(filePath);
    // Unsaved text of a file that is gone is still shown, to be saved again.
    const draft = result?.ok ? null : (window.api.getDraft?.(filePath) as { base?: string } | null | undefined);
    if (!result?.ok && !draft) {
      if (tab && !tab.loaded) tabs.remove(tab);
      if (await page.openUnsupportedFile(result, filePath)) return null;
      alertOnTarget(result?.error || 'Unable to open the file.');
      return null;
    }
    tab = tabs.add(filePath);
    if (!tab.loaded) tabs.fill(tab, draft ? (draft.base as string) : result.content || '', draft ? { missing: true } : result);
  }

  showFilesViewer();
  tabs.activate(tab as EditorTab);
  markActiveFile(filePath)?.scrollIntoView({ block: 'nearest' });
  if (line) (tab as EditorTab).panel.goToLocation(line, column);
  return (tab as EditorTab).panel;
}

/** After a file action of an explorer: the tabs follow a rename or a move, and close what went to the Trash. */
export async function applyFilesViewFileAction(change: unknown): Promise<void> {
  const tabs = ensureFilesEditor();
  for (const tab of [...tabs.tabs]) {
    const next = page.remapFileActionPath(tab.path, change);
    if (next === tab.path) continue;
    if (next) await tabs.relocate(tab, next);
    else tabs.remove(tab, { discard: true });
  }
}

export function openFileInWindow(filePath: string): Promise<void> {
  return (window.api.openFileWindow(filePath) as Promise<unknown>).then((opened) => {
    if (!opened) alertOnTarget(`Could not open ${fileBaseName(filePath)} in a window: it is no longer there.`);
  }).catch(err => alertOnTarget(errorMessage(err) || 'Could not open the window.'));
}

/** The editor's pop-out: what it shows, saved first, in a window of its own. */
async function popOutCurrentFile(panel: EditorTab['panel'] | undefined): Promise<void> {
  const filePath = panel?.filePath;
  if (!panel || !filePath) return;
  if (panel.isDirty()) await panel.flush();
  await openFileInWindow(filePath);
}

/** The editor's Save: agent files as before (save-memory), any other file as the file panel does. */
function saveFilesViewFile(filePath: string, text: string, options?: { create?: boolean; expectedVersion?: string }): Promise<unknown> {
  return !options?.create && isAgentFilePath(filePath) && /\.md$/i.test(filePath)
    ? window.api.saveMemory(filePath, text)
    : window.api.saveFileForPanel(filePath, text, options);
}

/**
 * Files dropped on the sidebar (files-drop.js): into the list, then each in a
 * tab of the Files tab's editor (`here`) or in a window of its own (`window`).
 */
export async function openDroppedFiles(paths: string[], target: string): Promise<void> {
  if (!paths.length) return;
  let result: OpenedChange | null;
  try { result = (await window.api.addOpenedFiles(paths)) as OpenedChange | null; } catch (err) { alertOnTarget(errorMessage(err) || 'Could not open the files.'); return; }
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
    if (page.activeTab() !== 'memory') (memoryTab() as HTMLElement | null)?.click();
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
