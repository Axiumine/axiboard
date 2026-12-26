// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reveal in Explorer View: a tab's file shown in the tree of its project's Files tab.
import { app } from '../../app/shell/state';
import { filesRootFor, filesRoots } from '../files-common/paths';
import type { FilesProject as Project } from '../files-common/paths';
import { queryInPage } from '../sidebar/owner-document';
import { editorProjectRoot, editorRelativePath } from '../viewer/editor-tabs';
import type { EditorTab } from '../viewer/editor-tabs';
import { openFileInProjectEditor } from './files-editors';
import { env } from './files-env';
import { FILES_HIDDEN, filesState, filesUi, inProjectWindow } from './files-store';
import { rerenderFilesTree } from './files-tree';

/** The folder a tab was opened from while the project still has it, else one that holds its file. */
function openedRoot(project: Project, path: string, from: string | null | undefined): string | null {
  const still = editorRelativePath(from, path) !== null && filesRoots(project).some(r => r.path === from);
  return still ? String(from) : filesRootFor(project, path);
}

/** The project and folder whose tree has a tab's file; null for a file outside every project's folders. */
function treeOf(path: string, data: EditorTab['data']): { project: Project; root: string } | null {
  const opened = data.projectId ? env.findTreeProject(data.projectId) : null;
  const root = opened ? openedRoot(opened, path, data.root) : null;
  if (opened && root) return { project: opened, root };
  const owner = editorProjectRoot(path);
  const project = owner ? env.findTreeProject(owner.projectId) : null;
  return project && owner?.root ? { project, root: owner.root } : null;
}

/**
 * What a tab's menu does to show its file in the tree of the project's Files
 * tab (editor-tabs.ts), or null when no tree on this window can: a file outside
 * every project's folders, or of another project than the window's.
 */
export function projectTreeReveal(tab: { path: string; data?: EditorTab['data'] }): (() => unknown) | null {
  // A session window has no project editors: the project's files are opened in the main window.
  if (env.sessionWindow()) return null;
  const tree = treeOf(tab.path, tab.data || {});
  if (!tree) return null;
  const { project, root } = tree;
  const rel = editorRelativePath(root, tab.path);
  if (rel === null || rel.split(/[\\/]/).some(part => FILES_HIDDEN.has(part))) return null;
  if (inProjectWindow() && env.projectWindow()?.projectId !== project.id) return null;
  return () => revealInProjectTree(project, root, rel);
}

/** The project's Files tab on screen. */
function showFilesTab(project: Project): void {
  if (inProjectWindow()) { env.showProjectTab(project, 'files'); return; }
  if (app.activeTab !== 'projects') queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]')?.click();
  env.selectProject(project.id, { tab: 'files' });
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
  showFilesTab(project);
  // The tree's selected row is the file the editor shows, so it is opened too.
  await openFileInProjectEditor(project, rel, { root });
  await rerenderFilesTree();
  env.projectViewer?.querySelector(`#ws-files-list .ws-file-row[data-rel="${CSS.escape(rel)}"]`)?.scrollIntoView({ block: 'center' });
}
