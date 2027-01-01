// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.js — assembles Git Graph tab payloads, dispatches the
// whitelisted mutating actions from git-actions.js, and owns the
// cross-cutting safety mechanisms the plan calls out: per-repo mutating
// action serialization, per-action timeout/cancel, a repo-identity-checked
// RepoConfig cache, and a debounced watcher on the repo's common git dir.
//
// This module is a singleton initialised with init(ctx), the same shape as
// projects.js/session-cache.js, so tests can hand it a fake db and fake git/
// git-actions modules without touching the real ones. `git.js` and
// `git-actions.js` are the only things this file shells out through; it
// never runs a git subprocess itself.
//
// Boundary note: this module does not check whether folderPath is attached
// to a project — that check happens one layer up, in projects.js, exactly
// like it already does for projectGitDiff.//
// Here are the wiring, the avatars, the action dispatcher and the repository watcher. Its parts: git-graph-reads.ts,
// git-graph-config.ts, git-graph-preferences.ts, git-graph-pseudo.ts, git-graph-state.ts (what init() hands over).

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { workingTreeStatus } from './git-graph-uncommitted';
import { fieldsOf, messageOf } from '../common/unknown-values';
import { beatStatus, statusOnce } from './status-once';
import { cancelRunning } from './cancel-running';
import { getGitGraphRepoConfig } from './git-graph-config';
import { getGitGraphGlobalPreferences } from './git-graph-preferences';
import { graph } from './git-graph-state';
import type { Dict, GraphActionEntry, GraphAvatars, GraphGit, GraphGitActions, GraphRemote, GraphServiceInitContext } from './git-graph-types';

const NETWORK_ACTION_IDS = new Set(['fetchRemote', 'fetchAllRemotes', 'fetchIntoLocalBranch', 'pullBranch', 'pullCurrentBranch', 'pushBranch']);
const REFS_WALK_MAX_ENTRIES = 20_000;

// Timing knobs, overridable via init(ctx) so tests can run in milliseconds
// instead of real minutes without touching the mechanism under test.
let DEFAULT_ACTION_TIMEOUT_MS = 30_000;
let NETWORK_ACTION_TIMEOUT_MS = 120_000;
// A commit runs the repository's hooks, which may lint or test.
let COMMIT_ACTION_TIMEOUT_MS = 10 * 60_000;
let REPO_WATCH_POLL_MS = 1500;
let REPO_WATCH_DEBOUNCE_MS = 300;
let REPO_WATCH_IDLE_SWEEP_MS = 5 * 60 * 1000;
// How long the working tree has to settle after a file event before its
// status is read again (see watchWorkingTree).
let REPO_WATCH_STATUS_DEBOUNCE_MS = 700;
// Where the working tree is not watched (Linux), how long between two reads of its status.
let REPO_WATCH_STATUS_BEAT_MS = 5000;
let REPO_WATCH_IDLE_MAX_MS = 15 * 60 * 1000;

let gitActionsOverride: GraphGitActions | null | undefined;
let avatarsOverride: GraphAvatars | null | undefined;

/** Wire dependencies. Mirrors projects.js's init(ctx) so tests can inject fakes. */
export function init(ctx: GraphServiceInitContext = {}): void {
  graph.db = ctx.db || null;
  graph.log = ctx.log || console;
  graph.send = typeof ctx.send === 'function' ? ctx.send : () => {};
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: an init() given a git of its own never loads the real one
  graph.git = ctx.git || (require('./git') as GraphGit);
  gitActionsOverride = ctx.gitActions || null;
  avatarsOverride = ctx.avatars || null;
  setTimings(ctx);
}

/** The timing knobs init() was handed; what it was not handed stays. */
function setTimings(ctx: GraphServiceInitContext): void {
  if (ctx.actionTimeoutMs) DEFAULT_ACTION_TIMEOUT_MS = ctx.actionTimeoutMs;
  if (ctx.networkActionTimeoutMs) NETWORK_ACTION_TIMEOUT_MS = ctx.networkActionTimeoutMs;
  if (ctx.commitActionTimeoutMs) COMMIT_ACTION_TIMEOUT_MS = ctx.commitActionTimeoutMs;
  if (ctx.repoWatchPollMs) REPO_WATCH_POLL_MS = ctx.repoWatchPollMs;
  if (ctx.repoWatchDebounceMs) REPO_WATCH_DEBOUNCE_MS = ctx.repoWatchDebounceMs;
  if (ctx.repoWatchIdleSweepMs) REPO_WATCH_IDLE_SWEEP_MS = ctx.repoWatchIdleSweepMs;
  if (ctx.repoWatchStatusDebounceMs) REPO_WATCH_STATUS_DEBOUNCE_MS = ctx.repoWatchStatusDebounceMs;
  if (ctx.repoWatchStatusBeatMs) REPO_WATCH_STATUS_BEAT_MS = ctx.repoWatchStatusBeatMs;
  if (ctx.repoWatchIdleMaxMs) REPO_WATCH_IDLE_MAX_MS = ctx.repoWatchIdleMaxMs;
}

// git-actions.js may not exist yet at require-time in a partially-built
// tree; requiring it lazily (rather than at module scope) means this whole
// service can still load and be tested before that file lands. Tests inject
// a fake table via init({ gitActions }).
function loadGitActions(): GraphGitActions {
  if (gitActionsOverride) return gitActionsOverride;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: loaded at the first use, and never where init() was handed the table
  return require('./git-actions') as GraphGitActions;
}
graph.loadGitActions = loadGitActions;

// --- Avatars (delegated to git-graph-avatars.js) ---

function loadAvatars(): GraphAvatars {
  if (avatarsOverride) return avatarsOverride;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: loaded when a picture is first asked for, and never where init() was handed a stand-in
  const { getAvatarUrl } = require('./git-graph-avatars') as typeof import('./git-graph-avatars');
  return { getAvatarUrl };
}

export async function getGitGraphAvatarUrl(dir: string, email: string) {
  const { config } = await getGitGraphRepoConfig(dir);
  const { preferences } = getGitGraphGlobalPreferences();
  const enabled = config.fetchAvatars ?? preferences.fetchAvatars;
  if (!enabled) return { ok: true, url: null };
  const avatars = loadAvatars();
  try {
    const remotes = await graph.git.remoteList(dir).catch((): GraphRemote[] => []);
    const origin = remotes.find((r) => r.name === 'origin') || remotes[0] || null;
    const url = await avatars.getAvatarUrl(email, { originUrl: origin ? origin.url : null, repoConfig: config });
    return { ok: true, url };
  } catch (err) {
    graph.log.info?.('[git-graph] avatar lookup failed', messageOf(err));
    return { ok: true, url: null };
  }
}

// --- Mutating action dispatcher ---

interface InFlightRecord {
  actionId: string;
  controller: AbortController;
  cancelled: boolean;
  timedOut: boolean;
}

const inFlight = new Map<string, InFlightRecord>(); // folderPath -> the running action

const isRunnable = (entry: GraphActionEntry | undefined): entry is Required<GraphActionEntry> => !!entry && typeof entry.run === 'function';

/** The action of the table by its id, or why there is none to run. */
function findAction(actionId: string): { entry: Required<GraphActionEntry> } | { error: string } {
  let actions: GraphGitActions['ACTIONS'];
  try {
    actions = loadGitActions().ACTIONS;
  } catch (err) {
    return { error: `Git actions are unavailable: ${messageOf(err)}` };
  }
  const entry = actions && actions[actionId];
  if (!isRunnable(entry)) {
    return { error: `Unknown git graph action: ${actionId}` };
  }
  return { entry };
}

function timeoutOf(actionId: string): number {
  if (actionId === 'commitStaged') return COMMIT_ACTION_TIMEOUT_MS;
  return NETWORK_ACTION_IDS.has(actionId) ? NETWORK_ACTION_TIMEOUT_MS : DEFAULT_ACTION_TIMEOUT_MS;
}

/** What an action that was stopped says: a push adds where that left the remote (git-push-stopped.ts). */
function stoppedAnswer(err: unknown, actionId: string, how: 'timed out' | 'was cancelled'): { error: string } {
  const after: unknown = fieldsOf(err)['afterStop'];
  return { error: typeof after === 'string' ? `The push ${how}. ${after}` : `git-graph: "${actionId}" ${how}` };
}

/** What an action that failed is answered with: that it took too long, was cancelled, or what it said. */
function failureAnswer(err: unknown, { actionId, timedOut, cancelled }: InFlightRecord): { error: string } {
  if (timedOut) return stoppedAnswer(err, actionId, 'timed out');
  if (cancelled) return stoppedAnswer(err, actionId, 'was cancelled');
  return { error: fieldsOf(err).message ? messageOf(err) : String(err) };
}

export async function runGitGraphAction(dir: string, actionId: string, params?: Dict) {
  const found = findAction(actionId);
  if ('error' in found) return found;
  if (inFlight.has(dir)) {
    return { error: 'An operation is already running for this repository' };
  }

  const controller = new AbortController();
  const record: InFlightRecord = { actionId, controller, cancelled: false, timedOut: false };
  inFlight.set(dir, record);
  const timer = setTimeout(() => {
    record.timedOut = true;
    controller.abort();
  }, timeoutOf(actionId));

  const onProgress = (text: string): void => {
    try {
      graph.send('git-graph-action-progress', { folderPath: dir, actionId, text });
    } catch {
      // A window that cannot be told hears nothing: the action goes on.
    }
  };

  try {
    const result = await found.entry.run(dir, params || {}, { signal: controller.signal, onProgress });
    return result && typeof result === 'object' ? { ok: true, ...result } : { ok: true };
  } catch (err) {
    return failureAnswer(err, record);
  } finally {
    clearTimeout(timer);
    inFlight.delete(dir);
  }
}

export function cancelGitGraphAction(dir: string, actionId?: string) {
  return cancelRunning(inFlight, dir, actionId);
}

// --- Repo-change watcher — polling fingerprint of HEAD/packed-refs/refs/*,
// deliberately not relying on fs.watch's inconsistent recursive support. ---

interface WatchState {
  commonDir: string;
  gitDir: string;
  fingerprint: string | null;
  primed: boolean;
  timer: NodeJS.Timeout;
  debounceTimer: NodeJS.Timeout | undefined;
  /** When it ends, unless somebody asks for it before. */
  until: number;
  statusSignature: string | null;
  statusTimer: NodeJS.Timeout | undefined;
  beatTimer: NodeJS.Timeout | undefined;
  statusRunning: boolean;
  statusAsked: number;
  treeWatcher: fs.FSWatcher | null;
}

const watches = new Map<string, WatchState>(); // folderPath -> its watcher state
let idleSweepTimer: NodeJS.Timeout | null = null;

function statMtime(file: string): number {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function computeFingerprint(commonDir: string, gitDir: string = commonDir): string {
  const parts: Array<string | number> = [statMtime(path.join(commonDir, 'HEAD')), statMtime(path.join(commonDir, 'packed-refs')), statMtime(path.join(commonDir, 'index'))];
  // A linked worktree keeps its HEAD and its index apart: without them,
  // staging in one went unnoticed.
  if (gitDir !== commonDir) parts.push(statMtime(path.join(gitDir, 'HEAD')), statMtime(path.join(gitDir, 'index')));
  const refsRoot = path.join(commonDir, 'refs');
  let count = 0;
  const stack: string[] = [refsRoot];
  while (stack.length && count < REFS_WALK_MAX_ENTRIES) {
    const current = String(stack.pop());
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (count >= REFS_WALK_MAX_ENTRIES) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      parts.push(`${full}:${statMtime(full)}`);
      count += 1;
    }
  }
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- tells whether the refs' files changed, by their paths and times: not a security use
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex'); // eslint-disable-line sonarjs/hashing -- a fingerprint that tells whether the refs changed, not a security use
}

// Editing a file never touches .git, so the fingerprint above misses it and
// the Uncommitted Changes row stayed as it was until the next commit or
// ref change. A recursive watch of the working tree (FSEvents on macOS,
// native on Windows) wakes a status check instead; only a change in what
// `git status` reports reaches the window, so builds and editors saving
// the same files over and over cost one status read each. Linux has no such
// watch that is safe on a large tree: there the status is read on a slow beat.
function watchWorkingTree(dir: string, state: WatchState): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    beatStatus(watches, dir, checkWorkingTree, REPO_WATCH_STATUS_BEAT_MS);
    return;
  }
  try {
    const watcher = fs.watch(dir, { recursive: true, persistent: false }, (_event, filename) => {
      const name = filename || '';
      if (name === '.git' || name.startsWith('.git/') || name.startsWith('.git\\')) return;
      clearTimeout(state.statusTimer);
      state.statusTimer = setTimeout(() => void checkWorkingTree(dir), REPO_WATCH_STATUS_DEBOUNCE_MS);
    });
    state.treeWatcher = watcher;
    watcher.on('error', () => {
      try {
        watcher.close();
      } catch {
        // Closed already: there is nothing left to stop.
      }
      state.treeWatcher = null;
    });
  } catch {
    state.treeWatcher = null;
  }
}

async function readWorkingTree(folderPath: string, state: WatchState): Promise<void> {
  let signature: string;
  try {
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- tells whether the status of the working tree changed, not a security use
    signature = crypto // eslint-disable-line sonarjs/hashing -- a fingerprint that tells whether the status changed, not a security use
      .createHash('sha1')
      .update(await workingTreeStatus(graph.git, folderPath))
      .digest('hex');
  } catch (err) {
    graph.log.info?.('[git-graph] working tree status failed', messageOf(err));
    return;
  }
  if (watches.get(folderPath) !== state || signature === state.statusSignature) return;
  const first = state.statusSignature === null;
  state.statusSignature = signature;
  if (first) return; // the baseline, read when the watch starts
  try {
    graph.send('git-graph-repo-changed', folderPath, { workingTree: true });
  } catch {
    // A window that cannot be told hears nothing; it reads the status when it asks again.
  }
}

const checkWorkingTree = (folderPath: string): Promise<void> => statusOnce(watches, folderPath, readWorkingTree);

function pollOnce(folderPath: string): void {
  const state = watches.get(folderPath);
  if (!state) return;
  const fp = computeFingerprint(state.commonDir, state.gitDir);
  if (!state.primed) {
    state.fingerprint = fp;
    state.primed = true;
    return;
  }
  if (fp === state.fingerprint) return;
  state.fingerprint = fp;
  clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    try {
      graph.send('git-graph-repo-changed', folderPath);
    } catch {
      // A window that cannot be told hears nothing: the watch goes on.
    }
  }, REPO_WATCH_DEBOUNCE_MS);
}

function sweepIdleWatches(): void {
  for (const [folderPath, state] of watches) if (Date.now() > state.until) stopRepoWatch(folderPath);
}

/** The watches being started, each with its start: a second ask for the same folder waits for it. */
const starting = new Map<string, Promise<void>>();

/** Watches a repository, or keeps its watch: for as long as an idle one stays or, with `keepMs`, that long. Who asked for longer keeps it. */
export async function ensureRepoWatch(dir: string, keepMs?: number): Promise<void> {
  if (!watches.has(dir)) {
    if (!starting.has(dir))
      starting.set(
        dir,
        startRepoWatch(dir).finally(() => starting.delete(dir)),
      );
    await starting.get(dir);
  }
  const state = watches.get(dir);
  if (state) state.until = Math.max(state.until, Date.now() + (keepMs ?? REPO_WATCH_IDLE_MAX_MS));
  if (keepMs !== undefined) setTimeout(sweepIdleWatches, keepMs + 1).unref();
}

async function startRepoWatch(dir: string): Promise<void> {
  let commonDir: string;
  let gitDir: string | null;
  try {
    [commonDir, gitDir] = await Promise.all([graph.git.gitCommonDir(dir), graph.git.run(['rev-parse', '--absolute-git-dir'], dir).catch(() => null)]);
  } catch {
    return;
  }
  // The same folder can be spelled two ways (a link in the path): compare what they are.
  const real = (p: string): string => {
    try {
      return fs.realpathSync(p);
    } catch {
      return p;
    }
  };
  if (!gitDir || real(gitDir) === real(commonDir)) gitDir = commonDir;
  const timer = setInterval(() => pollOnce(dir), REPO_WATCH_POLL_MS);
  const state: WatchState = { commonDir, gitDir, fingerprint: null, primed: false, timer, debounceTimer: undefined, until: 0, statusSignature: null, statusTimer: undefined, beatTimer: undefined, statusRunning: false, statusAsked: 0, treeWatcher: null };
  if (typeof state.timer.unref === 'function') state.timer.unref();
  watches.set(dir, state);
  pollOnce(dir); // establish the baseline fingerprint without firing a spurious change
  void checkWorkingTree(dir); // and the working tree's baseline status
  watchWorkingTree(dir, state);

  if (!idleSweepTimer) {
    idleSweepTimer = setInterval(sweepIdleWatches, REPO_WATCH_IDLE_SWEEP_MS);
    if (typeof idleSweepTimer.unref === 'function') idleSweepTimer.unref();
  }
}

export function stopRepoWatch(dir: string): void {
  const state = watches.get(dir);
  if (!state) return;
  clearInterval(state.timer);
  clearTimeout(state.debounceTimer);
  clearTimeout(state.statusTimer);
  clearTimeout(state.beatTimer);
  if (state.treeWatcher) {
    try {
      state.treeWatcher.close();
    } catch {
      // Closed already: there is nothing left to stop.
    }
  }
  watches.delete(dir);
}

/** @public The tests stop every watch with it between cases, through require(), which Knip does not follow. */
export function stopAllRepoWatches(): void {
  for (const folderPath of [...watches.keys()]) stopRepoWatch(folderPath);
  if (idleSweepTimer) {
    clearInterval(idleSweepTimer);
    idleSweepTimer = null;
  }
}

/** @public The tests read these from here, by a path knip does not follow. */
export { DEFAULT_GLOBAL_PREFS, DEFAULT_REPO_CONFIG } from './git-graph-defaults';
/** @public The tests read these from here, by a path knip does not follow. */
export { interleavePseudoCommits, synthesizeStashPseudoCommit, synthesizeUncommittedPseudoCommit } from './git-graph-pseudo';
export { getGitGraphCommitDetail, getGitGraphCompareDetail, getGitGraphFileAtRevision, getGitGraphFileDiffBetween, getGitGraphRemotes, getGitGraphTagDetails, getGitGraphUserDetails, getProjectGitGraph } from './git-graph-reads';
export { exportGitGraphRepoConfig, setGitGraphAvatarsSelfHostedGitLabHost, setGitGraphRepoConfig, trustGitGraphRepoConfig } from './git-graph-config';
/** @public The tests read these from here, by a path knip does not follow. */
export { getGitGraphRepoConfig } from './git-graph-config';
export { getGitGraphGlobalPreferences, setGitGraphGlobalPreferences } from './git-graph-preferences';
export type * from './git-graph-types';
