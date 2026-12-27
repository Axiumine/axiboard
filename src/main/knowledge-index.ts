// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Keeping the graphs of the Node Knowledge tab (knowledge.ts): indexing a folder, reading it again when its git
// state moves or a session ends, and reading again what a new .cbmignore block leaves out.

import { messageIn } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { allowedOr, cleanName, INDEX_MODES, requireProject, saveSettings, settingsFor } from './knowledge-settings';
import { allKnowledgeFolders, changed, folderRow, isCopy, knowledgeFolders, markIndexed, PROJECT_MODE, projectFolder, projectsWithFolder, requireFolder, samePath } from './knowledge-folders';
import { listProjects, nameFor } from './knowledge-names';
import { announceJob, failJob, JOB_DONE, jobFor, pollJob } from './knowledge-jobs';
import { reconcileFolder } from './knowledge-ignore';
import { linkCrossRepo } from './knowledge-links';
import { modules } from './knowledge-modules';
import { briefChanged } from './knowledge-agents';
import { textOf } from './knowledge-text';
import type { Dict, FolderEntry, FolderRow, IndexOpts, Job, KnowledgeSettings } from './knowledge-types';

// How long a modules() answer stands before a refresh of the folder reads it again.
const MODULES_TTL_MS = 10 * 60 * 1000;
const REFRESH_DEBOUNCE_MS = 3000;
// The git watcher of a folder stops after 15 idle minutes; enabled folders are touched more often.
const WATCH_KEEPALIVE_MS = 5 * 60 * 1000;

/** A call for a folder whose job runs already: it joins that one. */
async function joinJob(folderPath: string, running: Job, opts: IndexOpts) {
  // A change while the folder is read: read it again once this job ends.
  if (opts.kind === 'refresh') running.again = true;
  // Asked to wait: for the job under way (it already reads what changed before it started).
  if (opts.wait && running.done) await Promise.resolve(running.done).catch(() => {});
  return { ok: true, job: jobFor(folderPath), already: true };
}

function newJob(projectId: string, opts: IndexOpts, settings: KnowledgeSettings): Job {
  const mode = allowedOr(INDEX_MODES, opts.mode, settings.mode);
  return { projectId, name: null, state: 'queued', mode, kind: opts.kind === 'refresh' ? 'refresh' : 'index', startedAt: deps.now(), finishedAt: null, error: null, again: false };
}

/** Starts CBM's job for the folder; resolves to the arguments its status is asked with. */
async function startIndex(folderPath: string, job: Job, { settings, folder }: { settings: KnowledgeSettings; folder: FolderRow }): Promise<Dict> {
  // The folders inside with a graph of their own are left out of this one first.
  await reconcileFolder(folderPath).catch((err: unknown) => deps.log.warn?.('[knowledge] could not update .cbmignore', folderPath, messageIn(err)));
  const name = await nameFor(job.projectId, folderPath);
  job.name = name;
  // A project folder without a graph yet is named by CBM (pickName); its name is read back below.
  const repoArgs: Dict = name ? { repo_path: folderPath, name } : { repo_path: folderPath };
  const args: Dict = { ...repoArgs, mode: job.mode, async: true };
  if (settings.share[folderPath] && folder.mode !== PROJECT_MODE) args.persistence = true;
  // CBM set to ignore worktrees (ignore_worktrees) still takes one asked for by name.
  if (folder.mode === 'worktree') args.index_worktree = true;
  const started = await deps.client.call('index_repository', args);
  const state = started?.state || started?.status;
  if (typeof state === 'string') job.state = state;
  return repoArgs;
}

/** The name CBM gave a folder indexed without one (the project folder), kept like any other. */
async function adoptName(folderPath: string): Promise<string | null> {
  const listed = await listProjects();
  const existing = listed.find((p) => samePath(p.root_path, folderPath));
  const name = existing ? cleanName(existing.name) : null;
  if (!name) return null;
  for (const id of projectsWithFolder(folderPath)) {
    const s = settingsFor(id);
    if (s.names[folderPath]) continue;
    s.names[folderPath] = name;
    saveSettings(id, s);
  }
  return name;
}

/** The project folder's first graph: take the name CBM gave it. */
async function nameFirstGraph(folderPath: string, job: Job): Promise<void> {
  const named = await adoptName(folderPath).catch(() => null);
  if (named) {
    job.name = named;
    return;
  }
  failJob(job, 'codebase-memory-mcp indexed the folder but lists no graph of it');
  announceJob(folderPath);
}

/** Which repositories inside it the graph has, for the brief and the Coverage view: with an index asked for, and at most every few minutes with the refreshes. */
function readModules(projectId: string, folderPath: string, kind: string): void {
  const cached = memory.moduleCache.get(folderPath);
  if (kind === 'index' || !cached || deps.now() - cached.at > MODULES_TTL_MS) {
    modules(projectId, folderPath).catch((err: unknown) => deps.log.warn?.('[knowledge] modules', folderPath, messageIn(err)));
  }
}

/** What follows a graph that was read well. */
async function afterGraph(projectId: string, folderPath: string, kind: string): Promise<void> {
  const wasIndexed = Boolean(settingsFor(projectId).indexed[folderPath]);
  markIndexed(folderPath, true);
  watchEnabledFolders();
  // The brief names the folder once its first graph is there; a folder inside
  // another with a graph of its own now leaves that one.
  if (!wasIndexed) {
    for (const id of projectsWithFolder(folderPath)) briefChanged(id);
    reconcileSoon();
  }
  readModules(projectId, folderPath, kind);
  // Links between folders come with an index asked for, not with each refresh,
  // and not for a second checkout of a repository the project has nor for the project folder.
  const row = folderRow(projectId, folderPath);
  if (kind === 'index' && settingsFor(projectId).crossRepo && row?.mode !== PROJECT_MODE && !isCopy(projectId, row)) {
    await linkCrossRepo(projectId).catch((err: unknown) => deps.log.warn?.('[knowledge] cross-repo link failed', messageIn(err)));
  }
}

async function finishJob(projectId: string, folderPath: string, job: Job): Promise<Job> {
  // The folder left the project while it was read: forgetFolder() takes it from here.
  if (!projectsWithFolder(folderPath).length) return job;
  if (job.state === 'succeeded' && !job.name) await nameFirstGraph(folderPath, job);
  if (job.state === 'succeeded') await afterGraph(projectId, folderPath, job.kind);
  if (job.again) scheduleRefresh(folderPath);
  return job;
}

/**
 * Index a folder (or refresh its index: CBM only re-reads what changed).
 * Resolves once the job is started; 'knowledge-changed' follows it. With
 * `wait` it resolves when the job ends.
 */
export async function index(projectId: string, folderPath: string, opts: IndexOpts = {}) {
  const folder = requireFolder(projectId, folderPath);
  const running = memory.jobs.get(folderPath);
  if (running && !JOB_DONE.has(running.state)) return joinJob(folderPath, running, opts);
  const settings = settingsFor(projectId);
  // In the map before anything is awaited, so a second call joins this one.
  const job = newJob(projectId, opts, settings);
  // Settles when the job ends, from the start: a call that joins it while it starts can wait for it.
  let settle!: (job: Job) => void;
  job.done = new Promise((resolve) => {
    settle = resolve;
  });
  memory.jobs.set(folderPath, job);
  announceJob(folderPath);
  let repoArgs: Dict;
  try {
    repoArgs = await startIndex(folderPath, job, { settings, folder });
  } catch (err) {
    failJob(job, messageIn(err));
    job.finishedAt = deps.now();
    announceJob(folderPath);
    settle(job);
    throw err;
  }
  announceJob(folderPath);
  const done = pollJob(folderPath, job, repoArgs).then((finished) => finishJob(projectId, folderPath, finished));
  done.then(settle, () => settle(job));
  if (opts.wait) await done;
  else done.catch(() => {});
  return { ok: true, job: jobFor(folderPath) };
}

/** Index every folder of the project (the project folder first), one job after the other. */
export async function indexAll(projectId: string, opts: IndexOpts = {}) {
  requireProject(projectId);
  const folders = knowledgeFolders(projectId).map((f) => f.path);
  const run = async () => {
    for (const folder of folders) {
      try {
        await index(projectId, folder, { ...opts, wait: true });
      } catch (err) {
        deps.log.warn?.('[knowledge] index failed', folder, messageIn(err));
      }
    }
  };
  if (opts.wait) await run();
  else run().catch(() => {});
  return { ok: true, folders: folders.length };
}

// --- Refreshing ---

/**
 * The project whose settings have the folder refreshed: one with the code graph
 * turned on and automatic refresh kept, where it was indexed already.
 */
function refreshOwner(folderPath: string): string | null {
  return (
    projectsWithFolder(folderPath).find((id) => {
      const s = settingsFor(id);
      return s.enabled && s.autoRefresh && s.names[folderPath] && s.indexed[folderPath];
    }) || null
  );
}

/** Refresh a folder's index soon (its git state moved). */
export function scheduleRefresh(folderPath: string): boolean {
  const owner = refreshOwner(folderPath);
  if (!owner) return false;
  const pendingTimer = memory.refreshTimers.get(folderPath);
  if (pendingTimer) deps.timers.clearTimeout(pendingTimer);
  memory.refreshTimers.set(
    folderPath,
    deps.timers.setTimeout(() => {
      memory.refreshTimers.delete(folderPath);
      index(owner, folderPath, { kind: 'refresh' }).catch((err: unknown) => deps.log.warn?.('[knowledge] refresh failed', messageIn(err)));
    }, REFRESH_DEBOUNCE_MS),
  );
  return true;
}

/**
 * The folders whose git state starts a refresh: indexed ones of projects with
 * the graph on. Not the project folder, which is no repository: it is read
 * again when a session of the project ends and when the app starts
 * (sessionEnded, refreshProjectFolders).
 */
export function watchedFolders(): string[] {
  const out = new Set<string>();
  for (const project of deps.db.listProjects()) {
    const s = settingsFor(project.id);
    if (!s.enabled || !s.autoRefresh) continue;
    for (const f of deps.db.listProjectFolders(project.id)) if (s.names[f.path] && s.indexed[f.path]) out.add(f.path);
  }
  return [...out];
}

/** A session of the project ended: what it wrote in the project folder (plans, notes, tools) is read soon. */
export function sessionEnded(projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  const root = projectFolder(projectId);
  return root ? scheduleRefresh(root.path) : false;
}

/**
 * At start: the project folders with a graph are read again, one after the
 * other (sessions herdr-core kept running may have written there).
 */
export function refreshProjectFolders() {
  const roots: { owner: string; path: string }[] = [];
  for (const project of deps.db.listProjects()) {
    const root = projectFolder(project.id);
    const owner = root && refreshOwner(root.path);
    if (owner) roots.push({ owner, path: root.path });
  }
  const run = roots.reduce<Promise<unknown>>((chain, r) => chain.then(() => index(r.owner, r.path, { kind: 'refresh', wait: true }).catch((err: unknown) => deps.log.warn?.('[knowledge] refresh failed', r.path, messageIn(err)))), Promise.resolve());
  return { count: roots.length, done: run };
}

/**
 * Keep the git watcher (git-graph-service.js) of those folders running, so its
 * 'git-graph-repo-changed' reaches scheduleRefresh. Called at start, when
 * settings or indexes change, and every few minutes (an idle watch stops).
 */
export function watchEnabledFolders(): string[] {
  const { watchRepo } = deps;
  if (!watchRepo) return [];
  const folders = watchedFolders();
  for (const folder of folders) {
    try {
      Promise.resolve(watchRepo(folder)).catch(() => {});
    } catch {
      // The folder is watched again with the next round.
    }
  }
  return folders;
}

export function startWatching(): void {
  watchEnabledFolders();
  if (memory.keepAlive) return;
  memory.keepAlive = setInterval(watchEnabledFolders, WATCH_KEEPALIVE_MS);
  (memory.keepAlive as Partial<NodeJS.Timeout>).unref?.();
}

export function stopWatching(): void {
  if (memory.keepAlive) clearInterval(memory.keepAlive);
  memory.keepAlive = null;
}

// --- After a change of the .cbmignore blocks ---

/** Gets a folder's block right, and reads the folder again when it changed; true when it did. */
async function reconcileEntry(entry: FolderEntry, known: Map<string, FolderEntry>): Promise<boolean> {
  let result: { changed: boolean };
  try {
    result = await reconcileFolder(entry.path, known);
  } catch (err) {
    deps.log.warn?.('[knowledge] could not update .cbmignore', entry.path, messageIn(err));
    return false;
  }
  if (!result.changed) return false;
  const owner = textOf(entry.projectIds.find((id) => settingsFor(id).names[entry.path]) || entry.projectIds[0]);
  index(owner, entry.path, { kind: 'refresh' }).catch((err: unknown) => deps.log.warn?.('[knowledge] refresh failed', entry.path, messageIn(err)));
  return true;
}

async function reconcileAll(): Promise<{ ok: true; refreshed: string[] }> {
  const known = allKnowledgeFolders();
  const refreshed: string[] = [];
  for (const entry of known.values()) {
    // A folder without a graph gets its block with its first index, which writes it first.
    if (entry.indexed && (await reconcileEntry(entry, known))) refreshed.push(entry.path);
  }
  for (const entry of known.values()) for (const id of entry.projectIds) if (refreshed.includes(entry.path)) changed(id, entry.path, 'exclusions');
  return { ok: true, refreshed };
}

/**
 * Every folder of the tab with a graph gets its block right; a folder whose
 * block changed is read again (an incremental index drops what is now left
 * out, and takes back what is not). One pass at a time.
 */
export function reconcileExclusions() {
  const run = memory.reconciling.then(reconcileAll);
  memory.reconciling = run.catch(() => {});
  return run;
}

export function reconcileSoon(): void {
  reconcileExclusions().catch((err: unknown) => deps.log.warn?.('[knowledge] exclusions', messageIn(err)));
}
