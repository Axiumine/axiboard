// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab keeps for the page's lifetime, and each project's trees: its roots (the
// project folder, then every attached folder) and the root whose tab is showing.
import { filesRoots } from '../files-common/paths';
import type { FilesProject as Project } from '../files-common/paths';
import { env } from './files-env';
import type { Clip, CompareSource, DiffView, FilesState, FilesUi, ProjectEditor, SideEditor } from './files-tab-state';

interface Kept {
  /** "Open to the Side": { host, panel, projectId, root, rel }. */
  sideEditor: SideEditor | null;
  /** A comparison or a Timeline change shown in place of the editor. */
  diffView: DiffView | null;
  /** { mode: 'copy' | 'cut', root, rel, name, isDir } */
  clipboard: Clip | null;
  /** { root, rel, name } */
  compareSource: CompareSource | null;
}

export const kept: Kept = { sideEditor: null, diffView: null, clipboard: null, compareSource: null };

// The editor of each project's Files tab, made when first needed: project id ->
// { id, host, tabs, panel, root, rel }; the last three are of the file shown.
export const projectEditors = new Map<string, ProjectEditor>();

// Hidden from the tree, as a code editor's explorer hides them by default.
export const FILES_HIDDEN = new Set(['.git', '.svn', '.hg', 'CVS', '.DS_Store', 'Thumbs.db']);

/** The state other files read and (the tests) set, as the lets of the classic script were. */
export function getFilesClipboard(): Clip | null { return kept.clipboard; }
export function setFilesClipboard(value: Clip | null): void { kept.clipboard = value; }

export function filesUi(project: Project): FilesUi {
  if (!env.projectsUi.filesByProject) env.projectsUi.filesByProject = {};
  const all: Partial<Record<string, FilesUi>> = env.projectsUi.filesByProject;
  const ui = all[project.id] ?? { root: project.root, roots: new Map<string, FilesState>() };
  all[project.id] = ui;
  return ui;
}

/** The root whose tab is showing; the project folder when its folder was detached. */
export function currentFilesRoot(project: Project): string {
  const ui = filesUi(project);
  // Not overwritten: a folder missing from one refresh comes back with the next.
  return filesRoots(project).some(r => r.path === ui.root) ? ui.root : project.root;
}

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

export function inProjectWindow(): boolean {
  return !!env.projectWindow();
}
