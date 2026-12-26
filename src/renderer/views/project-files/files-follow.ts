// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// After a file action anywhere (this tab, a session's file browser): the listings are dropped,
// every tab's selection, open folders, Timeline and editors follow a renamed or moved entry,
// and what was deleted is closed.
import { filesRootFor, relativeIn } from '../files-common/paths';
import type { FilesProject as Project } from '../files-common/paths';
import type { EditorTab } from '../viewer/editor-tabs';
import { projectEntryPath, remapFileActionPath, remapFileActionRelative } from '../viewer/file-actions';
import { allProjectEditors } from './files-editors';
import { env } from './files-env';
import { closeSideEditor } from './files-side';
import { kept } from './files-store';
import { isText } from './files-tab-state';
import type { ActionResult, FilesState, FilesUi, ProjectEditor } from './files-tab-state';
import { rerenderFilesTree } from './files-tree';

function followTimeline(state: FilesState, change: ActionResult): void {
  if (!state.timeline) return;
  const rel = remapFileActionRelative(state.root, state.timeline.rel, change);
  if (!rel) state.timeline = null;
  else if (rel !== state.timeline.rel) state.timeline = { ...state.timeline, rel, name: env.pathBasename(rel), data: null };
}

function followState(state: FilesState, change: ActionResult): void {
  const selected = remapFileActionRelative(state.root, state.selected, change) ?? null;
  if (selected !== state.selected) state.openRequest = (state.openRequest || 0) + 1;
  state.selected = selected;
  const moved = (rels: Set<string>) => new Set([...rels].map(rel => remapFileActionRelative(state.root, rel, change)).filter(isText));
  state.expanded = moved(state.expanded);
  if (state.picked.size) state.picked = moved(state.picked);
  followTimeline(state, change);
}

/** The project's own files the page has read, under their old names. */
function dropReadFiles(project: Project, projectId: string, change: ActionResult): void {
  for (const key of env.projectsUi.files.keys()) {
    if (!key.startsWith(projectId + ':')) continue;
    const rel = key.slice(projectId.length + 1);
    if (remapFileActionRelative(project.root, rel, change) !== rel) env.projectsUi.files.delete(key);
  }
}

/** `change` is null for an action that moves and removes nothing. */
function refreshProject(projectId: string, ui: Partial<FilesUi>, change: ActionResult | null): void {
  const project = env.findTreeProject(projectId);
  if (!project || !ui.roots) return;
  for (const state of ui.roots.values()) {
    state.cache.clear();
    state.cacheGeneration = (state.cacheGeneration || 0) + 1;
    state.renderRequest = (state.renderRequest || 0) + 1;
    if (change) followState(state, change);
  }
  if (change) dropReadFiles(project, projectId, change);
}

/** A copied or compared entry that moved or went is forgotten. */
function moved(entry: { root: string; rel: string } | null, change: ActionResult): boolean {
  if (!entry) return false;
  const path = projectEntryPath(entry.root, entry.rel);
  return remapFileActionPath(path, change) !== path;
}

async function followTab(ed: ProjectEditor, tab: EditorTab, change: ActionResult): Promise<void> {
  const next = remapFileActionPath(tab.path, change);
  if (next === tab.path) return;
  // To the Trash: the tab goes, and its unsaved edits with it, as the question said.
  if (!next) { ed.tabs.remove(tab, { discard: true }); return; }
  const project = env.findTreeProject(tab.data.projectId);
  const root = project ? filesRootFor(project, next) : null;
  await ed.tabs.relocate(tab, next, root ? { root, rel: relativeIn(root, next) } : { root: null, rel: null });
}

async function followSide(change: ActionResult): Promise<void> {
  const side = kept.sideEditor;
  if (!side?.panel.filePath) return;
  const next = remapFileActionPath(side.panel.filePath, change);
  if (next === side.panel.filePath) return;
  const project = env.findTreeProject(side.projectId);
  const root = next && project ? filesRootFor(project, next) : null;
  if (next && root) {
    side.root = root;
    side.rel = relativeIn(root, next);
    await side.panel.relocate(env.pathBasename(side.rel), next);
  } else {
    closeSideEditor({ discard: !next });
  }
}

/** The clipboard, the file picked to compare and the open editors follow the change. */
async function followOpen(change: ActionResult): Promise<void> {
  if (moved(kept.clipboard, change)) kept.clipboard = null;
  if (moved(kept.compareSource, change)) kept.compareSource = null;
  for (const ed of allProjectEditors()) {
    for (const tab of [...ed.tabs.tabs]) await followTab(ed, tab, change);
  }
  await followSide(change);
}

export async function applyProjectFileAction(change: ActionResult): Promise<void> {
  const follows = !['create', 'duplicate', 'copy'].some((action) => action === change.action);
  for (const [projectId, ui] of Object.entries<Partial<FilesUi>>(env.projectsUi.filesByProject || {})) {
    refreshProject(projectId, ui, follows ? change : null);
  }
  if (follows) {
    await followOpen(change);
    // The sidebar's Files tab holds files of any folder (files-view.js).
    await env.applyFilesViewFileAction(change);
  }
  await rerenderFilesTree();
}
