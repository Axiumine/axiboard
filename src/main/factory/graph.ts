// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph.ts: the code graph (codebase-memory-mcp, CBM) of the software factory.
//
// By default the judges and the builder of a job read the graph of the repository's main folder (the one the Node Knowledge tab
// keeps), which shows the code before the job's change; `forJob` says which graph that is, when CBM indexed it and whether the
// base branch has moved on since. A run reaches it only through the factory's graph server (graph-server.ts), which is bound to
// that one graph. A folder may also ask for a graph of each job's worktree (`indexWorktree`), made after the
// worktree's setup and deleted with it: it costs about the size of the main graph in disk, so it needs twice that in free
// space and never more graphs than the concurrency.
//
// Nothing here may leave a graph behind: the worktrees live under `worktreesRoot`, and a graph whose folder is there and is gone
// is deleted (`sweep` at start-up, `forget` when the engine removes a worktree), whoever made it (CBM's own auto_index does too:
// see claude-args.ts). It works through CBM's tools only (the app's session), so it never touches a graph outside that folder.
// This file does not use knowledge.ts: its file cap is full, and the one thing it needs of it is `graphOf`, handed over.

import path from 'node:path';
import type { FactoryJob } from '../../common/factory/types';
import type { PromptGraph } from './prompts';
import { isList } from '../../common/unknown-values';

type Dict = Record<string, unknown>;

/** What the module needs of the app's CBM session (cbm-client.ts). */
interface CbmCaller {
  call(tool: string, args?: Dict, opts?: { timeoutMs?: number; job?: boolean }): Promise<unknown>;
}

interface GraphDeps {
  client: CbmCaller;
  /** CBM's program, as the app's session runs it; null when there is none. */
  binary: () => string | null;
  /** The graph the Node Knowledge tab keeps for a folder of the project: its CBM name, and whether it is indexed. */
  graphOf: (projectId: string, folder: string) => { name: string; indexed: boolean } | null;
  git: (args: string[], cwd: string) => Promise<{ code: number; stdout: string }>;
  /** Where the factory's worktrees are (`<data>/factory/worktrees`). */
  worktreesRoot: string;
  /** Where CBM keeps its graphs: the disk a worktree graph is written to. */
  cacheDir: string;
  statfs: (dir: string) => Promise<{ bavail: number | bigint; bsize: number | bigint }>;
  exists: (file: string) => boolean;
  realpath: (file: string) => string;
  platform: string;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
}

/** The graph a run reads: its name, and what the prompt says of it. The run reaches it through the graph server (graph-server.ts). */
type JobGraph = PromptGraph;

type WorktreeGraph = { indexed: true; name: string } | { indexed: false; reason: string };

interface CbmGraph {
  name: string;
  root: string;
  sizeBytes: number | null;
}

const MiB = 1024 * 1024;
/** What a graph of an unknown repository is taken to weigh, for the free space check (the repository's own graph is used when it has one). */
const DEFAULT_ESTIMATE = 512 * MiB;
const POLL_MS = 1000;
const INDEX_MAX_MS = 30 * 60 * 1000;
const POLL_UNKNOWN_MAX = 10;
const PAGE = 500;
const PAGES_MAX = 10;
const JOB_DONE = new Set(['succeeded', 'failed', 'cancelled']);
const JOB_STATES = new Set(['queued', 'running', 'cancelling', ...JOB_DONE]);
const NAME_BASE_MAX = 60;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Whether `child` is a path under `parent` (never the folder itself). */
function isUnder(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Whether the older of two instants is after the newer; an instant that cannot be read counts for nothing. */
function isStale(indexedAt: string | null, commitAt: string | null): boolean {
  const indexed = indexedAt === null ? Number.NaN : Date.parse(indexedAt);
  if (Number.isNaN(indexed)) return true;
  const commit = commitAt === null ? Number.NaN : Date.parse(commitAt);
  return !Number.isNaN(commit) && commit > indexed;
}

/** The name of the graph of a job's worktree: the main graph's name, then the job (CBM names are short). */
function worktreeGraphName(mainName: string, jobId: string): string {
  return `${mainName.slice(0, NAME_BASE_MAX)}-wt-job-${jobId.slice(0, 8)}`;
}

/** One entry of list_projects: the graph it names (no entry when it has no name or no folder). */
function graphOfItem(item: unknown): CbmGraph[] {
  const name = isDict(item) ? textOf(item.name) : null;
  const root = isDict(item) ? textOf(item.root_path) : null;
  if (!isDict(item) || name === null || root === null) return [];
  return [{ name, root, sizeBytes: typeof item.size_bytes === 'number' ? item.size_bytes : null }];
}

/** CBM's graphs, as list_projects pages give them (with their sizes when asked). */
async function listGraphs(client: CbmCaller, withSizes: boolean): Promise<CbmGraph[]> {
  const graphs: CbmGraph[] = [];
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const answer = await client.call('list_projects', { limit: PAGE, offset: page * PAGE, ...(withSizes ? { detail: 'stats' } : {}) });
    const items = isDict(answer) && isList(answer.projects) ? answer.projects : [];
    graphs.push(...items.flatMap((item) => graphOfItem(item)));
    if (!isDict(answer) || answer.has_more !== true || items.length === 0) break;
  }
  return graphs;
}

/** When CBM indexed the graph, or null when it does not say; undefined when the graph is not there (or not ready) for this folder. */
async function statusOf(client: CbmCaller, name: string): Promise<{ indexedAt: string | null; root: string } | undefined> {
  const answer = await client.call('index_status', { project: name });
  const root = isDict(answer) ? textOf(answer.root_path) : null;
  if (!isDict(answer) || answer.status !== 'ready' || root === null) return undefined;
  return { indexedAt: textOf(answer.indexed_at), root };
}

/** The date of the commit a ref names, as git prints it (ISO), or null when the ref does not resolve. */
async function commitDate(deps: GraphDeps, folder: string, ref: string): Promise<string | null> {
  try {
    const out = await deps.git(['log', '-1', '--format=%cI', ref], folder);
    return out.code === 0 && out.stdout.trim() !== '' ? out.stdout.trim() : null;
  } catch {
    return null;
  }
}

/** The graph of the folder: what CBM says of the one the tab keeps, and whether the base branch is newer. */
async function folderGraph(deps: GraphDeps, job: FactoryJob, baseRef: string): Promise<PromptGraph | null> {
  const known = deps.graphOf(job.projectId, job.folder);
  if (known === null || !known.indexed) return null;
  const status = await statusOf(deps.client, known.name);
  if (status === undefined) return null;
  const stale = isStale(status.indexedAt, await commitDate(deps, job.folder, baseRef));
  return { name: known.name, indexedAt: status.indexedAt, stale, scope: 'folder' };
}

/** The graph of the job's own worktree, when it has one that is there. */
async function ownGraph(deps: GraphDeps, job: FactoryJob): Promise<PromptGraph | null> {
  const known = deps.graphOf(job.projectId, job.folder);
  if (job.worktree === undefined || known === null) return null;
  const name = worktreeGraphName(known.name, job.id);
  // A graph CBM does not have, or one it cannot tell of, is a job without its own: the folder's graph is read.
  const status = await statusOf(deps.client, name).catch(() => undefined);
  if (status === undefined || path.resolve(status.root) !== path.resolve(job.worktree)) return null;
  return { name, indexedAt: status.indexedAt, stale: false, scope: 'worktree' };
}

/** Which graph a job's runs read: its worktree's when it has one, else the folder's; none when there is no CBM or no graph. */
async function graphForJob(deps: GraphDeps, job: FactoryJob, baseRef: string): Promise<JobGraph | null> {
  if (deps.platform === 'win32' || deps.binary() === null) return null;
  try {
    return (await ownGraph(deps, job)) ?? (await folderGraph(deps, job, baseRef));
  } catch (err) {
    deps.log(`factory: code graph of ${job.folder}: ${messageOf(err)}`);
    return null;
  }
}

/** The roots a path under the worktrees folder may be written with: as given, and as the file system spells it. */
function rootsOf(deps: GraphDeps): string[] {
  const given = path.resolve(deps.worktreesRoot);
  try {
    return [...new Set([given, deps.realpath(given)])];
  } catch {
    return [given];
  }
}

/** Deletes the graphs of folders under the worktrees folder that no longer exist, those `match` accepts; the number deleted. */
async function deleteGone(deps: GraphDeps, match: (root: string) => boolean): Promise<number> {
  if (deps.binary() === null || !deps.exists(deps.worktreesRoot)) return 0;
  const roots = rootsOf(deps);
  let deleted = 0;
  for (const graph of await listGraphs(deps.client, false)) {
    const root = path.resolve(graph.root);
    if (!roots.some((parent) => isUnder(parent, root)) || !match(root) || deps.exists(root)) continue;
    try {
      await deps.client.call('delete_project', { project: graph.name });
      deleted += 1;
    } catch (err) {
      deps.log(`factory: could not delete the code graph ${graph.name}: ${messageOf(err)}`);
    }
  }
  return deleted;
}

/** The free bytes of the disk a path is on (of its nearest folder that exists). */
async function freeBytes(deps: GraphDeps, file: string): Promise<number> {
  let dir = path.resolve(file);
  while (!deps.exists(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const stats = await deps.statfs(dir);
  return Number(stats.bavail) * Number(stats.bsize);
}

const mib = (bytes: number): number => Math.round(bytes / MiB);

/** Why a job's worktree may not have a graph now, or null when it may: CBM is there, there is room on the disk and fewer graphs than `maxLive`. */
async function whyNot(deps: GraphDeps, job: FactoryJob, maxLive: number): Promise<string | null> {
  if (deps.binary() === null) return 'codebase-memory-mcp is not installed';
  const graphs = await listGraphs(deps.client, true);
  const roots = rootsOf(deps);
  const live = graphs.filter((graph) => roots.some((parent) => isUnder(parent, path.resolve(graph.root))) && deps.exists(graph.root));
  if (live.length >= maxLive) return `${live.length} worktree graphs are there already (the concurrency is ${maxLive})`;
  const main = deps.graphOf(job.projectId, job.folder);
  const estimate = graphs.find((graph) => graph.name === main?.name)?.sizeBytes ?? DEFAULT_ESTIMATE;
  const free = await freeBytes(deps, deps.cacheDir);
  return free >= 2 * estimate ? null : `${mib(free)} MiB are free and the graph needs about ${mib(estimate)} MiB, twice that is asked`;
}

/** The state CBM reports for an indexing job when it is one it knows, with the error it gave, else null. */
function knownJob(answer: unknown): { state: string; error: string | null } | null {
  if (!isDict(answer)) return null;
  const state = textOf(answer.state) ?? textOf(answer.status);
  return state !== null && JOB_STATES.has(state) ? { state, error: textOf(answer.error) } : null;
}

/** Why an indexing job that did not succeed ended. */
function indexError(state: string, why: string | null): Error {
  const reason = why === null ? '' : `: ${why}`;
  return new Error(`codebase-memory-mcp ${state} the indexing${reason}`);
}

/**
 * Waits for the CBM job that indexes `repoArgs` to end; throws when it fails, is lost or takes too long. False when `cancelled`
 * says the wait is not wanted any more (the job was stopped): CBM goes on with what it started, and the caller forgets it.
 */
async function waitForIndex(deps: GraphDeps, repoArgs: Dict, cancelled: () => boolean): Promise<boolean> {
  const started = deps.now();
  let unknown = 0;
  for (;;) {
    await deps.sleep(POLL_MS);
    if (cancelled()) return false;
    if (deps.now() - started > INDEX_MAX_MS) throw new Error('codebase-memory-mcp did not finish within half an hour');
    const answer = await deps.client.call('index_repository', { ...repoArgs, status: true }, { job: true });
    const job = knownJob(answer);
    if (job?.state === 'succeeded') return true;
    if (job !== null && JOB_DONE.has(job.state)) throw indexError(job.state, job.error);
    unknown = job === null ? unknown + 1 : 0;
    if (unknown >= POLL_UNKNOWN_MAX) throw new Error('codebase-memory-mcp lost track of the indexing');
  }
}

/** Indexes the job's worktree under its own name, and waits until CBM is done; null when the wait was cancelled. */
async function indexTree(deps: GraphDeps, job: FactoryJob, worktree: string, cancelled: () => boolean): Promise<string | null> {
  const known = deps.graphOf(job.projectId, job.folder);
  const base = known?.name ?? (path.basename(job.folder).replace(/[^A-Za-z0-9._-]/g, '-') || 'repo');
  const name = worktreeGraphName(base, job.id);
  const repoArgs = { repo_path: worktree, name };
  // CBM set to ignore worktrees still takes one asked for by name.
  await deps.client.call('index_repository', { ...repoArgs, index_worktree: true, async: true });
  return (await waitForIndex(deps, repoArgs, cancelled)) ? name : null;
}

/** The code graph of the factory over `deps`. */
function createFactoryGraph(deps: GraphDeps) {
  return {
    /** The graph the agents of a job read, or null: they go on with Read, Grep and Glob. `baseRef` is what the job's change is measured from. */
    forJob: (job: FactoryJob, baseRef: string): Promise<JobGraph | null> => graphForJob(deps, job, baseRef),
    /** Deletes the graphs of worktrees that are gone (start-up). */
    sweep: (): Promise<number> => deleteGone(deps, () => true),
    /** Deletes the graphs of this worktree once it is gone (the engine removed it). */
    forget: (worktree: string): Promise<number> => {
      const relative = path.relative(path.resolve(deps.worktreesRoot), path.resolve(worktree));
      return deleteGone(deps, (root) => rootsOf(deps).some((parent) => path.join(parent, relative) === root));
    },
    /** Indexes the job's worktree when there is room; says why not otherwise. A failure of CBM throws. */
    async indexWorktree(job: FactoryJob, opts: { maxLive: number; cancelled?: () => boolean }): Promise<WorktreeGraph> {
      const { worktree } = job;
      if (worktree === undefined) return { indexed: false, reason: 'the job has no worktree' };
      const reason = await whyNot(deps, job, opts.maxLive);
      if (reason !== null) return { indexed: false, reason };
      const name = await indexTree(deps, job, worktree, opts.cancelled ?? (() => false));
      return name === null ? { indexed: false, reason: 'the job was stopped' } : { indexed: true, name };
    },
  };
}

type FactoryGraph = ReturnType<typeof createFactoryGraph>;

export { createFactoryGraph, isStale, worktreeGraphName };
export type { FactoryGraph, GraphDeps, JobGraph, WorktreeGraph };
