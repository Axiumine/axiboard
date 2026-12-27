// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The same view in the project's window. The Files window opened from the main window shows
// what the project's page shows there: the folder's tab, each tree's open folders and selected
// file, and the open files. The main window leaves them in localStorage, which the app's
// windows share; the project's window takes them as it loads, or at once when it is already open.
import { fieldsIn } from '../../../common/unknown-values';
import type { FilesProject as Project } from '../files-common/paths';
import { closeDiffView } from './files-diff';
import { ensureProjectEditor, projectEditorStorageKey } from './files-editors';
import { env } from './files-env';
import { openFileToSide } from './files-side';
import { currentFilesRoot, filesState, filesUi, inProjectWindow, kept } from './files-store';

// Older than this, it was left for a window that never opened.
export const FILES_VIEW_MAX_AGE_MS = 60 * 1000;

export function filesViewKey(projectId: string): string {
  return `projectWindowFiles:${projectId}`;
}

interface LeftView {
  at: number;
  root: string;
  trees: { root: string; expanded: string[]; selected: string | null | undefined }[];
  files: unknown;
  side: { root: string; rel: string } | null;
}

/** The open files of a project's editor, as it stored them. */
function storedFiles(projectId: string): unknown {
  try {
    return fieldsIn(JSON.parse(localStorage.getItem(projectEditorStorageKey(projectId)) || 'null')).files || [];
  } catch {
    return [];
  }
}

function sideFile(projectId: string): LeftView['side'] {
  const side = kept.sideEditor;
  return side?.projectId === projectId && side.panel.filePath && side.root && side.rel ? { root: side.root, rel: side.rel } : null;
}

/** In the main window, before the project's Files tab opens in its window. */
export function leaveFilesViewForWindow(project: Project): void {
  // The window reads unsaved text from the drafts.
  env.flushViewerDrafts();
  const files = storedFiles(project.id);
  const root = currentFilesRoot(project);
  const view: LeftView = {
    at: Date.now(),
    root,
    trees: [...filesUi(project).roots.values()].map((tree) => ({ root: tree.root, expanded: [...tree.expanded], selected: tree.selected })),
    files,
    side: sideFile(project.id),
  };
  try {
    localStorage.setItem(filesViewKey(project.id), JSON.stringify(view));
  } catch {
    /* a full store: the window opens as it was */
  }
}

const isLeftView = (value: unknown): value is LeftView => !!value;

/** What was left, taken out of the store; null when it is missing, unreadable or old. */
function takeLeft(key: string): LeftView | null {
  let left: unknown = null;
  try {
    left = JSON.parse(localStorage.getItem(key) || 'null');
    localStorage.removeItem(key);
  } catch {
    /* unreadable: nothing was left */
  }
  if (!isLeftView(left)) return null;
  const fresh = Date.now() - left.at < FILES_VIEW_MAX_AGE_MS;
  return fresh ? left : null;
}

/** In the project's Files window: take over what the main window left for it. Null when it left nothing. */
export function takeFilesViewFromMain(project: Project): LeftView | null {
  if (!inProjectWindow() || env.projectWindow()?.tab !== 'files') return null;
  const view = takeLeft(filesViewKey(project.id));
  if (!view) return null;
  const ui = filesUi(project);
  ui.root = view.root;
  ui.view = 'explorer';
  for (const tree of view.trees) {
    const state = filesState(project, tree.root);
    state.expanded = new Set(tree.expanded);
    state.selected = tree.selected;
  }
  if (kept.diffView?.projectId === project.id) closeDiffView({ restore: false });
  ensureProjectEditor(project.id).tabs.mirror(view.files);
  return view;
}

/** Draw a project window's page with `draw`, on the main window's view when it left one. */
export function drawWithFilesViewFromMain(project: Project, draw: () => unknown): void {
  const view = takeFilesViewFromMain(project);
  draw();
  if (view?.side) void openFileToSide(project, view.side.root, view.side.rel);
}

const storageBound = new WeakSet<object>();

function onStoredView(event: StorageEvent): void {
  const own = env.projectWindow();
  if (!inProjectWindow() || own?.tab !== 'files') return;
  if (!event.newValue || event.key !== filesViewKey(own.projectId)) return;
  const project = env.findTreeProject(own.projectId);
  if (project)
    drawWithFilesViewFromMain(project, () => {
      env.renderOverview();
    });
}

/** The project's window follows the view the main window leaves in localStorage (once for a window). */
export function bindProjectWindowStorage(): void {
  if (typeof window === 'undefined' || storageBound.has(window)) return;
  storageBound.add(window);
  const target: Partial<Window> = window;
  target.addEventListener?.('storage', onStoredView);
}
