// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editors of the Files tab: each project's, with every file opened in it in a tab of its
// own (editor-tabs.ts). Its DOM moves between renders rather than being rebuilt, so the
// re-render every projects-changed event triggers does not reload a file underneath the cursor.
// Saving CLAUDE.md or AGENTS.md of the project folder goes through save-project-brief, which
// writes both files and every worktree's bridge copy.
import type { FileSaveAnswer, WindowApi } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import { alertOnTarget } from '../../ui/overlay-target';
import type { FilesProject as Project } from '../files-common/paths';
import { editorProjectName } from '../viewer/editor-tabs';
import type { EditorTabData } from '../viewer/editor-tab-data';
import type { EditorTab, EditorTabs as EditorTabsClass } from '../viewer/editor-tabs';
import { openUnsupportedFile, projectEntryPath } from '../viewer/file-actions';
import { saveRefused, saveWritten } from '../viewer/save-answer';
import type { PanelSaved } from '../viewer/save-answer';
import type { ViewerPanel as ViewerPanelClass } from '../viewer/viewer-panel';
import { closeDiffView, editorMessage } from './files-diff';
import { env } from './files-env';
import { markSelectedRow } from './files-rows';
import { currentFilesRoot, filesState, inProjectWindow, kept, projectEditors } from './files-store';
import { asked, viewerOf } from './files-tab-state';
import type { FilesState, ProjectEditor, ReadResult, SaveTarget } from './files-tab-state';

// Files the brief names and the agent creates on demand; opening one from a
// card creates it so there is something to edit. (The plan, its phases and the
// todos are in Axiboard's database since 1.5: the Plan and Todos tabs edit them.)
export const PROJECT_OWN_FILES = ['memory.md'];

/** Each project remembers its own open files; its window apart from the main one, whose view it is given. */
export function projectEditorStorageKey(projectId: string, projectWindow: boolean = inProjectWindow()): string {
  return `editorTabs:${projectWindow ? 'project-window' : 'project'}:${projectId}`;
}

/** A closed file is no longer the one its folder's tree has selected. */
function unselectClosed({ data }: EditorTab): void {
  const { projectId: id, root, rel } = data;
  const project = env.findTreeProject(id);
  const state = project && root ? filesState(project, root) : null;
  if (state && state.selected === rel) state.selected = null;
}

export function ensureProjectEditor(projectId: string): ProjectEditor {
  const made = projectEditors.get(projectId);
  if (made) return made;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  let tabs: EditorTabsClass | null = null; // made below: its callbacks take the editor
  const ed: ProjectEditor = {
    id: projectId,
    host,
    get tabs(): EditorTabsClass {
      return present(tabs, 'editor tabs');
    },
    get panel(): ViewerPanelClass | null {
      return viewerOf(this.tabs.active?.panel);
    },
    get root(): string | null {
      return this.tabs.active?.data.root || null;
    },
    get rel(): string | null {
      return this.tabs.active?.data.rel || null;
    },
  };
  tabs = new env.EditorTabs(host, {
    storageKey: projectEditorStorageKey(projectId),
    createPanel: (element, tab, shared) =>
      new env.ViewerPanel(element, {
        ...shared,
        copyPath: true,
        copyContent: true,
        language: 'auto',
        storageKey: 'markdownPreviewMode',
        previewByDefault: true,
        onSave: (filePath, content, options) => saveProjectEditorFile({ ...tab.data, panel: tab.panel }, filePath, content, options),
        // Go to Definition into another file: in a tab of its own.
        openFile: (filePath, at) => openProjectEditorLocation(ed, filePath, at),
      }),
    // A tab picked cannot be while a diff is up, so this one follows a tab closed by a file action: the diff stays.
    onSelect: (tab) => showProjectEditorTab(ed, tab, { keepDiff: true }),
    projectName: (tab) => env.findTreeProject(tab.data.projectId)?.name || editorProjectName(tab.path),
    onActivate: (tab) => {
      followProjectEditorTab(ed, tab);
    },
    onRemove: unselectClosed,
  });
  projectEditors.set(projectId, ed);
  return ed;
}

/** The editors of every project with files open, of pages not shown since the start too. */
export function allProjectEditors(): ProjectEditor[] {
  const own = env.projectWindow();
  const projects = own ? [own.projectId] : (env.cachedProjectTreeAll?.projects || []).map((p) => p.id);
  for (const id of projects) {
    if (localStorage.getItem(projectEditorStorageKey(id))) ensureProjectEditor(id);
  }
  return [...projectEditors.values()];
}

/** The project's tree marks the file of the tab shown. */
export function followProjectEditorTab(ed: ProjectEditor, tab: EditorTab | null): void {
  const project = env.findTreeProject(ed.id);
  if (!project) return;
  const mine = tab && tab.data.projectId === project.id && tab.data.root ? { root: tab.data.root, rel: tab.data.rel } : null;
  if (mine) filesState(project, mine.root).selected = mine.rel;
  if (env.selectedProject()?.id !== project.id) return;
  markSelectedRow(mine && mine.root === currentFilesRoot(project) ? mine.rel : null);
}

/** The text not saved of a file, when the page keeps drafts. */
function draftOf(path: string): { base?: unknown } | null | undefined {
  const api: Partial<WindowApi> = window.api;
  return api.getDraft?.(path);
}

type Fill = [content: Parameters<EditorTabsClass['fill']>[1], preview: Parameters<EditorTabsClass['fill']>[2]];

/** What a tab is filled with: the file as read, or its unsaved text when it is gone; null when there is neither. */
function fillOf(path: string, result: ReadResult | null | undefined): Fill | null {
  if (result?.ok) return [result.content, result];
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = draftOf(path);
  return draft ? [draft.base, { missing: true }] : null;
}

function readTab(tab: EditorTab): Promise<ReadResult | null | undefined> {
  const project = env.findTreeProject(tab.data.projectId);
  if (project && tab.data.root) return readForEditor(project, tab.data.root, tab.data.rel);
  // A file outside the project's folders, or of a project that is gone.
  return asked(() => window.api.readFileForPanel(tab.path));
}

/** Read a tab's file into it. False when it cannot be shown: the tab goes, and says why, unless `quiet`. */
export async function loadProjectEditorTab(ed: ProjectEditor, tab: EditorTab, { quiet = false }: { quiet?: boolean } = {}): Promise<boolean> {
  const result = await readTab(tab);
  if (!ed.tabs.tabs.includes(tab)) return false;
  if (tab.loaded) return true;
  const fill = fillOf(tab.path, result);
  if (fill) {
    ed.tabs.fill(tab, ...fill);
    return true;
  }
  ed.tabs.remove(tab);
  if (!quiet) alertOnTarget(result?.error || 'Could not open the file.');
  return false;
}

/** The project's editor put on screen, in place of a diff unless it is to stay. */
function bringForward(ed: ProjectEditor, keepDiff: boolean): void {
  const diff = kept.diffView?.projectId === ed.id;
  // The page may be another project's by now: its editor stays where it is.
  if (env.selectedProject()?.id !== ed.id || (keepDiff && diff)) return;
  if (diff) closeDiffView({ restore: false });
  const host = env.projectViewer?.querySelector<HTMLElement>('#ws-editor');
  if (host && ed.host.parentElement !== host) host.replaceChildren(ed.host);
}

/**
 * A tab picked, or brought back with the page (`restoring`): read when needed, then shown. One
 * brought back whose file is gone goes without a word, and the one used before it is shown.
 */
export async function showProjectEditorTab(ed: ProjectEditor, tab: EditorTab, { keepDiff = false, restoring = false }: { keepDiff?: boolean; restoring?: boolean } = {}): Promise<void> {
  const request = (ed.request = (ed.request || 0) + 1);
  const shown = tab.loaded || (await loadProjectEditorTab(ed, tab, { quiet: restoring }));
  if (request !== ed.request) return;
  if (!shown) {
    const before = restoring ? ed.tabs.lastUsed() : null;
    if (before) await showProjectEditorTab(ed, before, { keepDiff, restoring });
    return;
  }
  bringForward(ed, keepDiff);
  ed.tabs.activate(tab);
}

export function isBriefFile(ed: Pick<SaveTarget, 'root' | 'rel'>, project: Project): boolean {
  return ed.root === project.root && (ed.rel === 'CLAUDE.md' || ed.rel === 'AGENTS.md');
}

interface SaveOptions {
  create?: boolean;
  expectedVersion?: string;
  /** The user picked the kind of line end in the editor. */
  eolChosen?: boolean;
}

function saveBrief(projectId: string, ed: SaveTarget, content: string, options: SaveOptions | undefined): Promise<FileSaveAnswer | null | undefined> {
  // A kept text shown for a file that could not be read is no file's version: '' makes a file that is gone, and leaves one that is there.
  const { create, expectedVersion, eolChosen }: SaveOptions = options ?? {};
  const version = create ? '' : expectedVersion;
  // Only what the computer is told: the caller's other options stay here.
  const read = { ...(version === undefined ? {} : { file: ed.rel, version }), ...(eolChosen ? { eolChosen } : {}) };
  return window.api.saveProjectBrief(projectId, content, ...(Object.keys(read).length ? [read] : []));
}

/**
 * The brief comes back with its folder block restored when the user had removed it: show what
 * is on disk now. Returns the text on disk.
 */
function restoredBrief(ed: SaveTarget, written: { filePath: string; content: string }, result: FileSaveAnswer): string {
  const { filePath, content } = written;
  if (typeof result.content !== 'string') return content;
  if (result.content !== content) {
    present(ed.panel, 'viewer').open(env.pathBasename(String(ed.rel)), filePath, result.content, { fresh: true, ...(result.version && { version: result.version }) });
  }
  return result.content;
}

/** The project's CLAUDE.md saved: the plan's line of the page reads it again. */
function noteProjectBrief(project: Project | null | undefined, ed: SaveTarget, saved: string): void {
  if (!project || ed.root !== project.root || ed.rel !== 'CLAUDE.md') return;
  env.projectsUi.files.set(env.fileKey(project, ed.rel), { content: saved, at: Date.now() });
  env.renderPlanMeta(project);
}

export async function saveProjectEditorFile(ed: SaveTarget | null | undefined, filePath: string, content: string, options?: SaveOptions): Promise<PanelSaved> {
  if (!ed) return { ok: false };
  const project = env.findTreeProject(ed.projectId);
  const brief = !!project && isBriefFile(ed, project);
  const result = await (brief ? saveBrief(project.id, ed, content, options) : window.api.saveFileForPanel(filePath, content, options));
  if (!result || result.error || result.ok === false) return saveRefused(result, alertOnTarget, 'Could not save the file.');
  const saved = brief ? restoredBrief(ed, { filePath, content }, result) : content;
  noteProjectBrief(project, ed, saved);
  return saveWritten(result);
}

export async function readForEditor(project: Project, root: string, rel: string | null | undefined): Promise<ReadResult | null | undefined> {
  const read = () => asked(() => window.api.readProjectFile(root, rel));
  let result = await read();
  // The project's own files are not made up front; opening one to write it
  // is the moment it comes into being.
  if (!result?.ok && root === project.root && PROJECT_OWN_FILES.some((own) => own === rel)) {
    const created = await window.api.createProjectFile(project.id, rel);
    if (created?.ok) {
      result = await read();
      filesState(project, root).cache.clear();
    }
  }
  return result;
}

/** A file being opened from a tree. */
interface Opening {
  project: Project;
  root: string;
  rel: string;
  state: FilesState;
  host: HTMLElement;
  ed: ProjectEditor;
  filePath: string;
  /** Still the last file asked for, on the same page. */
  current(): boolean;
}

/** The row picked and the editor the file goes to; null when the page has no editor area. */
function startOpening(project: Project, root: string, rel: string): Opening | null {
  const state = filesState(project, root);
  state.selected = rel;
  const request = (state.openRequest = (state.openRequest || 0) + 1);
  const host = env.projectViewer?.querySelector<HTMLElement>('#ws-editor');
  if (!host) return null;
  markSelectedRow(rel);
  const ed = ensureProjectEditor(project.id);
  const shown = (ed.request = (ed.request || 0) + 1);
  const current = (): boolean => state.openRequest === request && ed.request === shown && host.isConnected && env.selectedProject()?.id === project.id;
  return { project, root, rel, state, host, ed, filePath: projectEntryPath(root, rel), current };
}

/** Already open: its tab, with whatever is typed in it. */
function showOpenTab({ project, root, rel, host, ed }: Opening, tab: EditorTab): void {
  closeDiffView({ restore: false });
  host.replaceChildren(ed.host);
  Object.assign(tab.data, { projectId: project.id, root, rel });
  ed.tabs.activate(tab);
}

/** A file only another application shows. Restoring the Files tab must never launch one. */
async function keepOutOfEditor({ root, state, host, ed, filePath }: Opening, result: ReadResult, allowExternal: boolean): Promise<void> {
  state.selected = ed.root === root ? ed.rel : null;
  markSelectedRow(state.selected);
  if (ed.tabs.tabs.length) host.replaceChildren(ed.host);
  if (allowExternal) await openUnsupportedFile(result, filePath, root);
}

function showOpenFailure({ ed, host }: Opening, tab: EditorTab | null | undefined, message: string): void {
  if (tab) ed.tabs.remove(tab);
  if (ed.tabs.tabs.length) alertOnTarget(message);
  else host.replaceChildren(editorMessage(message));
}

function showReadFile(at: Opening, tab: EditorTab | null | undefined, result: ReadResult | null | undefined): void {
  const { project, root, rel, host, ed, filePath } = at;
  const path = tab?.path || result?.filePath || filePath;
  const fill = fillOf(path, result);
  if (!fill) {
    showOpenFailure(at, tab, result?.error || 'Could not open the file.');
    return;
  }
  closeDiffView({ restore: false });
  host.replaceChildren(ed.host);
  const added = ed.tabs.add(path, { projectId: project.id, root, rel });
  if (!added.loaded) ed.tabs.fill(added, ...fill);
  ed.tabs.activate(added);
}

/** The tab that has the file already, if one does. */
function tabOf({ ed, root, rel, filePath }: Opening): EditorTab | null | undefined {
  return ed.tabs.tabs.find((t) => t.data.root === root && t.data.rel === rel) || ed.tabs.find(filePath);
}

export async function openFileInProjectEditor(project: Project, rel: string, { allowExternal = false, root = currentFilesRoot(project) }: { allowExternal?: boolean; root?: string } = {}): Promise<void> {
  const at = startOpening(project, root, rel);
  if (!at) return;
  const tab = tabOf(at);
  if (tab?.loaded) {
    showOpenTab(at, tab);
    return;
  }
  const result = await readForEditor(project, root, rel);
  if (!at.current()) return;
  if (result?.code === 'PREVIEW_UNAVAILABLE') await keepOutOfEditor(at, result, allowExternal);
  else showReadFile(at, tab, result);
}

/** The data of a tab opened for a file in one of a project's folders; none for a file outside them. */
function folderTabData(project: Project | null | undefined, filePath: string): EditorTabData {
  const root = project ? env.filesRootFor(project, filePath) : null;
  if (!project || !root) return {};
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  return {
    projectId: project.id,
    root,
    rel: filePath
      .slice(root.length + 1)
      .split(sep)
      .join('/'),
  };
}

/** Go to Definition into another file: its tab, at { line, column }. Resolves to the tab's viewer. */
export async function openProjectEditorLocation(ed: ProjectEditor, filePath: string, { line, column }: { line?: number | undefined; column?: number | undefined } = {}): Promise<ViewerPanelClass | null> {
  const data = folderTabData(env.findTreeProject(ed.id), filePath);
  const tab = ed.tabs.find(filePath) || ed.tabs.add(filePath, data);
  await showProjectEditorTab(ed, tab);
  if (!tab.loaded) return null;
  const viewer = viewerOf(tab.panel);
  if (line) present(viewer, 'viewer').goToLocation(line, column);
  return viewer;
}
