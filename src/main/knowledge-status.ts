// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab shows first (knowledge.ts): the program, and each folder of the project with its
// graph, its job and the graphs inside it.

import path from 'node:path';
import { fieldsIn, messageIn } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { cleanName, requireProject, settingsFor } from './knowledge-settings';
import { allKnowledgeFolders, changed, isInsidePath, knowledgeFolders, markIndexed, realOrResolved, requireFolder, samePath } from './knowledge-folders';
import { listProjects, nameFor } from './knowledge-names';
import { jobFor } from './knowledge-jobs';
import { agentsStatus } from './knowledge-agents';
import type { CbmProject, FolderRow, InnerGraph, KnowledgeSettings, StatusFolder } from './knowledge-types';

export function binaryStatus() {
  const found = deps.client.refresh();
  if (!memory.latestAsked) {
    memory.latestAsked = true;
    deps.locator
      .latestCbm({ fetchImpl: deps.fetchImpl })
      .then((v) => {
        memory.latestVersion = v;
        if (v) deps.emit('knowledge-changed', { projectId: null, reason: 'latest' });
      })
      .catch(() => {});
  }
  const asset = deps.locator.assetFor();
  const { latestVersion, download } = memory;
  return {
    found: found ? { path: found.path, version: found.version, source: found.source, ok: found.ok } : null,
    minimum: deps.locator.MIN_VERSION.join('.'),
    pinned: deps.locator.CBM_VERSION,
    latest: latestVersion,
    updateAvailable: !!(found && latestVersion && deps.locator.isNewerVersion(latestVersion, found.version)),
    canDownload: !!asset,
    installDir: deps.locator.defaultInstallDir(),
    releasePage: deps.locator.RELEASE_PAGE,
    download: download ? { ...download } : null,
  };
}

interface Listed {
  listed: CbmProject[];
  settings: KnowledgeSettings;
}

/** A folder of the tab before its graph is looked for. */
function statusFolder(f: FolderRow, settings: KnowledgeSettings): StatusFolder {
  const isWorktree = f.mode === 'worktree';
  return {
    path: f.path,
    // 'project' (the project folder), 'in-place' or 'worktree'.
    mode: f.mode,
    // A worktree's repository (its main checkout) and branch.
    sourcePath: isWorktree ? f.sourcePath || null : null,
    branch: isWorktree ? f.branch || null : null,
    name: settings.names[f.path] || null,
    shared: settings.share[f.path] ?? false,
    indexed: false,
    index: null,
    job: jobFor(f.path),
    error: null,
    // Other CBM graphs of folders inside this one (see innerGraphs).
    inner: [],
  };
}

/** The innermost folder of the tab that holds `root`, by its real path. */
function ownerOf(root: string, known: { path: string; real: string }[]): { path: string; real: string } | null {
  let owner: { path: string; real: string } | null = null;
  for (const k of known) {
    if (!isInsidePath(root, k.real)) continue;
    if (!owner || isInsidePath(k.real, owner.real)) owner = k;
  }
  return owner;
}

/**
 * The CBM graphs of folders inside a folder of the tab that are not folders of
 * the tab themselves, by that folder: their files are in its graph already.
 * CBM makes one when an agent's session starts in a subfolder (auto_index
 * reads the session's folder, not its repository's). The tab names them and
 * deletes one when asked (deleteInnerGraph), never on its own: it did not make them.
 */
function innerGraphs(listed: CbmProject[]): Map<string, InnerGraph[]> {
  const known = [...allKnowledgeFolders().keys()].map((p) => ({ path: p, real: realOrResolved(p) }));
  const knownReal = new Set(known.map((k) => k.real));
  const out = new Map<string, InnerGraph[]>();
  for (const graph of listed) {
    const { root_path: rootPath, name: given } = fieldsIn(graph);
    const name = cleanName(given);
    if (typeof rootPath !== 'string') continue;
    const root = realOrResolved(rootPath);
    if (!root || !name || knownReal.has(root)) continue;
    const owner = ownerOf(root, known);
    if (!owner) continue;
    const list = out.get(owner.path) || [];
    list.push({ name, path: rootPath, rel: path.relative(owner.real, root).split(path.sep).join('/') });
    out.set(owner.path, list);
  }
  return out;
}

/** The graph of one folder as CBM lists it now, and what it says of its index. */
async function readGraph(projectId: string, folder: StatusFolder, { listed, settings }: Listed): Promise<void> {
  const existing = listed.find((p) => (folder.name ? p.name === folder.name : samePath(p.root_path, folder.path)));
  if (!existing) {
    // Deleted outside the app (CBM's own tools, a cleared cache).
    if (settings.indexed[folder.path]) markIndexed(folder.path, false);
    return;
  }
  if (!folder.name) folder.name = await nameFor(projectId, folder.path, listed);
  folder.indexed = true;
  if (!settings.indexed[folder.path]) markIndexed(folder.path, true);
  try {
    folder.index = await deps.client.call('index_status', { project: folder.name });
  } catch (err) {
    folder.error = messageIn(err);
  }
}

/** Fills the folders with their graphs; what stopped it, when something did. */
async function readGraphs(projectId: string, folders: StatusFolder[], settings: KnowledgeSettings): Promise<string | null | undefined> {
  try {
    const listed = await listProjects();
    const inner = innerGraphs(listed);
    for (const folder of folders) folder.inner = inner.get(folder.path) || [];
    for (const folder of folders) await readGraph(projectId, folder, { listed, settings });
    return null;
  } catch (err) {
    return messageIn(err);
  }
}

/**
 * What the tab shows first: the binary, the session, the project's settings
 * and each attached folder with its CBM name, index status and job.
 */
export async function status(projectId: string) {
  requireProject(projectId);
  const settings = settingsFor(projectId);
  const binary = binaryStatus();
  const folders = knowledgeFolders(projectId).map((f) => statusFolder(f, settings));
  const usable = !!(binary.found && binary.found.ok);
  const error = usable ? await readGraphs(projectId, folders, settings) : null;
  return { ok: true, binary, client: deps.client.status(), agents: usable ? agentsStatus() : null, settings, folders, error };
}

/** Delete one of the graphs innerGraphs() found inside a folder of the project, and only such a one. */
export async function deleteInnerGraph(projectId: string, folderPath: string, name: string) {
  requireFolder(projectId, folderPath);
  const listed = await listProjects();
  const match = (innerGraphs(listed).get(folderPath) || []).find((g) => g.name === name);
  if (!match) throw new Error('That graph is not one inside this folder');
  await deps.client.call('delete_project', { project: match.name });
  changed(projectId, folderPath, 'inner-deleted');
  return { ok: true, deleted: match.name };
}
