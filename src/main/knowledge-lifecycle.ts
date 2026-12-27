// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the graphs of the Node Knowledge tab follow (knowledge.ts): the project's settings, a project made or
// deleted, folders that join or leave it, and the graphs nothing uses any more.

import fs from 'node:fs';
import path from 'node:path';
import { fieldsIn, isList, isObject, messageIn } from '../common/unknown-values';
import { currentCbmDir, deps, memory } from './knowledge-state';
import { cleanName, requireProject, saveSettings, SETTINGS_PREFIX, settingsFor } from './knowledge-settings';
import { allKnowledgeFolders, changed, folderRow, foldersWithGraph, isInsidePath, knowledgeFolders, markIndexed, PROJECT_MODE, projectFolder, projectsWithFolder, realOrResolved, requireFolder, samePath } from './knowledge-folders';
import { assignedNames, knownName, listProjects } from './knowledge-names';
import { JOB_DONE } from './knowledge-jobs';
import { index, reconcileSoon, watchEnabledFolders } from './knowledge-index';
import { briefChanged } from './knowledge-agents';
import type { FolderChange, KnowledgeSettings, Orphan, OrphanRaw } from './knowledge-types';

// Graphs whose delete CBM did not take (not running, busy): sweepOrphans() tries again.
const ORPHANS_KEY = 'knowledge-orphans';
const ORPHANS_MAX = 500;
// Settings key: the graphs of the app's own folders (its CBM session's cwd before) were deleted once.
const APP_GRAPHS_KEY = 'knowledge-app-graphs-swept';
// How long a worktree's graph waits for a job still reading it before the delete goes ahead.
const FORGET_WAIT_MS = 2 * 60 * 1000;

/** The folders of the project whose graph is shared through the repository, as the patch says. */
function shareAs(projectId: string, share: KnowledgeSettings['share'], patch: object): KnowledgeSettings['share'] {
  // The project folder is not a repository to share a graph through.
  const folders = new Set(
    knowledgeFolders(projectId)
      .filter((f) => f.mode !== PROJECT_MODE)
      .map((f) => f.path),
  );
  const next = { ...share };
  for (const [folder, on] of Object.entries(fieldsIn(patch))) {
    if (!folders.has(folder)) continue;
    if (on === true) next[folder] = true;
    else Reflect.deleteProperty(next, folder);
  }
  return next;
}

function patched(projectId: string, current: KnowledgeSettings, patch: unknown): KnowledgeSettings {
  const p = fieldsIn(patch);
  const next = { ...current };
  for (const key of ['enabled', 'mode', 'toolProfile', 'crossRepo', 'autoRefresh', 'savedQueries']) {
    if (key in p) Object.assign(next, { [key]: p[key] });
  }
  if (p.share && typeof p.share === 'object') next.share = shareAs(projectId, current.share, p.share);
  return next;
}

/** Turned off: what Axiboard added to OpenCode's service for its folders goes, where it is certainly its own, and no other project with the graph on has the folder. */
function graphTurnedOff(projectId: string): void {
  try {
    deps.onGraphOff(
      projectId,
      knowledgeFolders(projectId).map((f) => f.path),
      foldersWithGraph(projectId),
    );
  } catch (err) {
    deps.log.warn?.('[knowledge] could not take the graph away from OpenCode', messageIn(err));
  }
}

/** Change the project's Node Knowledge settings; names are the module's own and cannot be set here. */
export function setSettings(projectId: string, patch: unknown) {
  requireProject(projectId);
  const current = settingsFor(projectId);
  saveSettings(projectId, patched(projectId, current, patch));
  const settings = settingsFor(projectId);
  watchEnabledFolders();
  if (current.enabled !== settings.enabled || current.crossRepo !== settings.crossRepo) briefChanged(projectId);
  if (current.enabled && !settings.enabled) graphTurnedOff(projectId);
  // Turned on: the folders without a graph are read now, the project folder first.
  if (!current.enabled && settings.enabled) {
    for (const f of knowledgeFolders(projectId)) if (!settings.indexed[f.path]) void autoIndex(projectId, f.path);
  }
  deps.emit('knowledge-changed', { projectId, reason: 'settings' });
  return { ok: true, settings };
}

/**
 * A new project (projects.js onProjectCreated) starts with the code graph on:
 * its project folder is read now, the attached folders as they join.
 */
export function projectCreated({ projectId }: { projectId?: string } = {}): void {
  if (!projectId || !deps.db.getProject(projectId)) return;
  saveSettings(projectId, { ...settingsFor(projectId), enabled: true });
  deps.emit('knowledge-changed', { projectId, reason: 'settings' });
  const root = projectFolder(projectId);
  if (root) void autoIndex(projectId, root.path);
}

/**
 * A project was deleted (projects.js onProjectDeleted; its attached folders
 * were reported detached before). The project folder stays on disk, but its
 * graph goes when no other project has that folder, and so do the settings.
 */
export async function projectDeleted({ projectId, root }: { projectId?: string; root?: unknown } = {}) {
  if (!projectId) return { ok: false };
  const s = settingsFor(projectId);
  const rootPath = typeof root === 'string' && path.isAbsolute(root) ? root : null;
  let deleted = false;
  if (rootPath) {
    const name = s.names[rootPath] || null;
    if (name && !projectsWithFolder(rootPath).length) {
      const forgetting = memory.forgetting.then(() => deleteGraph(name, rootPath)).catch(() => false);
      memory.forgetting = forgetting;
      deleted = await forgetting;
    }
  }
  if (typeof deps.db.deleteSetting === 'function') deps.db.deleteSetting(SETTINGS_PREFIX + projectId);
  else deps.db.setSetting(SETTINGS_PREFIX + projectId, null);
  reconcileSoon();
  return { ok: true, deleted };
}

function clearRefresh(folderPath: string): void {
  const pendingTimer = memory.refreshTimers.get(folderPath);
  if (!pendingTimer) return;
  deps.timers.clearTimeout(pendingTimer);
  memory.refreshTimers.delete(folderPath);
}

/** Remove a folder's code graph from CBM (its ADR too). The name stays for the next index. */
export async function deleteIndex(projectId: string, folderPath: string) {
  requireFolder(projectId, folderPath);
  const name = knownName(projectId, folderPath);
  const result = await deps.client.call('delete_project', { project: name });
  memory.jobs.delete(folderPath);
  clearRefresh(folderPath);
  // No graph any more: no refresh brings it back, and the brief stops naming it.
  markIndexed(folderPath, false);
  memory.moduleCache.delete(folderPath);
  for (const id of projectsWithFolder(folderPath)) {
    changed(id, folderPath, 'deleted');
    briefChanged(id);
  }
  // A folder around it reads its files again.
  reconcileSoon();
  return { ok: true, result };
}

// --- Worktrees: a graph of their own while they are in a project ---

/** The folder sits inside another folder of the tab (of any project). */
function insideAnotherFolder(folderPath: string): boolean {
  const real = realOrResolved(folderPath);
  for (const other of allKnowledgeFolders().keys()) {
    if (other !== folderPath && isInsidePath(real, realOrResolved(other))) return true;
  }
  return false;
}

/**
 * Index a folder of a project with the graph on, when CBM is there: one
 * folder after the other, each once the deletes asked before it are done.
 * Skipped when, by its turn, the folder left or the graph was turned off.
 */
function autoIndex(projectId: string, folderPath: string): Promise<unknown> {
  const found = deps.client.refresh();
  if (!found || !found.ok) return memory.autoIndexing;
  const deletes = memory.forgetting;
  memory.autoIndexing = memory.autoIndexing
    .then(() => deletes)
    .then(() => {
      if (!settingsFor(projectId).enabled || !folderRow(projectId, folderPath)) return null;
      return index(projectId, folderPath, { wait: true });
    })
    .catch((err: unknown) => deps.log.warn?.('[knowledge] could not index a folder that joined', folderPath, messageIn(err)));
  return memory.autoIndexing;
}

/**
 * A folder joined a project or left it (projects.js onFolderChange). One that
 * joins a project with the graph on is indexed; a worktree as a CBM project
 * of its own (a Lens project too). A worktree that leaves, removed or only
 * detached, loses its graph; any other folder keeps it. A folder is read
 * after the deletes asked before it, so a worktree that moves keeps its name.
 */
export function folderChanged({ projectId, folder, change }: FolderChange = {}): void {
  if (!projectId || !folder || typeof folder.path !== 'string') return;
  const folderPath = folder.path;
  if (change === 'detached') {
    // A worktree, or a folder inside another folder of the tab (whose graph
    // takes its files back), loses its graph once no project has it.
    if (folder.mode === 'worktree' || insideAnotherFolder(folderPath)) {
      memory.forgetting = memory.forgetting.then(() => forgetFolder(projectId, folderPath)).catch((err: unknown) => deps.log.warn?.("[knowledge] could not delete a folder's graph", folderPath, messageIn(err)));
    }
    reconcileSoon();
    return;
  }
  if (change === 'attached' && settingsFor(projectId).enabled) void autoIndex(projectId, folderPath);
}

const isNamedOrphan = (value: unknown): value is OrphanRaw & { name: string } => isObject(value) && !!cleanName(value.name);

function orphans(): Orphan[] {
  const raw = deps.db.getSetting(ORPHANS_KEY);
  return isList(raw) ? raw.filter(isNamedOrphan).map((o): Orphan => ({ name: o.name, path: typeof o.path === 'string' ? o.path : null })) : [];
}

function saveOrphans(list: Orphan[]): void {
  deps.db.setSetting(ORPHANS_KEY, list.slice(-ORPHANS_MAX));
}

function dropFolder(projectId: string, folderPath: string): void {
  const s = settingsFor(projectId);
  let dropped = false;
  for (const key of ['names', 'indexed', 'share', 'worktrees'] as const) {
    if (folderPath in s[key]) {
      Reflect.deleteProperty(s[key], folderPath);
      dropped = true;
    }
  }
  if (dropped) saveSettings(projectId, s);
}

/** Waits for a job still reading the folder to end, for FORGET_WAIT_MS at most. */
async function jobOver(folderPath: string): Promise<void> {
  const running = memory.jobs.get(folderPath);
  if (!running || JOB_DONE.has(running.state)) return;
  running.again = false;
  let timer: unknown = null;
  await Promise.race([
    Promise.resolve(running.done).catch(() => {}),
    new Promise<void>((r) => {
      timer = deps.timers.setTimeout(r, FORGET_WAIT_MS);
    }),
  ]);
  deps.timers.clearTimeout(timer);
}

/** Delete a graph from CBM, once a job still reading the folder ends. False when CBM did not take it: the name is kept for later. */
async function deleteGraph(name: string, folderPath: string): Promise<boolean> {
  await jobOver(folderPath);
  clearRefresh(folderPath);
  try {
    await deps.client.call('delete_project', { project: name });
  } catch (err) {
    deps.log.warn?.('[knowledge] the graph stays for now', name, messageIn(err));
    saveOrphans(
      orphans()
        .filter((o) => o.name !== name)
        .concat({ name, path: folderPath }),
    );
    return false;
  }
  memory.jobs.delete(folderPath);
  saveOrphans(orphans().filter((o) => o.name !== name));
  return true;
}

/**
 * A folder left a project: its name goes from the project's settings and,
 * when no project has the folder any more, its graph goes from CBM (and from
 * every project's settings). A delete CBM does not take is tried again by
 * sweepOrphans().
 */
export async function forgetFolder(projectId: string, folderPath: string) {
  const name = settingsFor(projectId).names[folderPath] || null;
  const owners = projectsWithFolder(folderPath);
  let deleted = false;
  if (name && !owners.length) deleted = await deleteGraph(name, folderPath);
  dropFolder(projectId, folderPath);
  if (!owners.length) {
    for (const p of deps.db.listProjects()) if (p.id !== projectId) dropFolder(p.id, folderPath);
  }
  changed(projectId, folderPath, 'forgotten');
  return { ok: true, name, deleted };
}

interface Stale {
  projectId: string;
  folder: string;
}

/** The folders a project still names though it has them no more, and that are gone or were worktrees. */
function staleFolders(): Stale[] {
  const stale: Stale[] = [];
  for (const project of deps.db.listProjects()) {
    const s = settingsFor(project.id);
    const own = new Set(knowledgeFolders(project.id).map((f) => f.path));
    for (const folder of Object.keys(s.names)) {
      if (own.has(folder)) continue;
      if (s.worktrees[folder] || !fs.existsSync(folder)) stale.push({ projectId: project.id, folder });
    }
  }
  return stale;
}

function appCbmDir(): string | null {
  const dir = currentCbmDir();
  return typeof dir === 'string' && path.isAbsolute(dir) ? dir : null;
}

/**
 * Once: the graphs CBM made of the app's own cbm folder, where the app's CBM
 * session used to start (with auto_index on, CBM reads the folder a session
 * starts in). The session starts in the home folder now, which CBM never indexes.
 */
async function sweepAppGraphs(): Promise<number> {
  const dir = appCbmDir();
  if (!dir) return 0;
  let deleted = 0;
  for (const graph of await listProjects()) {
    if (!cleanName(graph.name) || !samePath(graph.root_path, dir)) continue;
    await deps.client.call('delete_project', { project: graph.name });
    deleted += 1;
  }
  deps.db.setSetting(APP_GRAPHS_KEY, true);
  return deleted;
}

async function forgetStale(stale: Stale[]): Promise<number> {
  let deleted = 0;
  for (const { projectId, folder } of stale) {
    const r = await forgetFolder(projectId, folder).catch((err: unknown) => {
      deps.log.warn?.('[knowledge] sweep', folder, messageIn(err));
      return null;
    });
    if (r?.deleted) deleted += 1;
  }
  return deleted;
}

async function deleteOrphans(): Promise<number> {
  let deleted = 0;
  for (const orphan of orphans()) {
    // A folder took the name again in the meantime: that graph is in use.
    if (assignedNames().taken.has(orphan.name)) {
      saveOrphans(orphans().filter((o) => o.name !== orphan.name));
      continue;
    }
    if (await deleteGraph(orphan.name, orphan.path || '')) deleted += 1;
  }
  return deleted;
}

/**
 * Delete the graphs nothing uses any more: the ones whose delete CBM did not
 * take, and those of folders that left their project while the app could
 * not act (a worktree, or a folder gone from disk). Never a graph a project
 * still has attached. CBM starts only when there is something to delete.
 */
export async function sweepOrphans() {
  const stale = staleFolders();
  const appGraphs = deps.db.getSetting(APP_GRAPHS_KEY) !== true && !!appCbmDir();
  if (!stale.length && !orphans().length && !appGraphs) return { ok: true, deleted: 0 };
  const found = deps.client.refresh();
  if (!found || !found.ok) return { ok: false, deleted: 0 };
  let deleted = 0;
  if (appGraphs) {
    deleted += await sweepAppGraphs().catch((err: unknown) => {
      deps.log.warn?.("[knowledge] sweep of the app's graphs", messageIn(err));
      return 0;
    });
  }
  deleted += await forgetStale(stale);
  deleted += await deleteOrphans();
  return { ok: true, deleted };
}
