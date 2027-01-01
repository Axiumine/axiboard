// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-watch.ts — the History's watch of a Mercurial repository, with git's event (git-graph-service.ts):
// 'git-graph-repo-changed' with the folder when what the graph shows moves, and with { workingTree: true }
// when only what `hg status` says does. It polls the files of .hg. hg writes its dirstate on a status too,
// so a dirstate that changes only asks for the status again: the same answer sends nothing.

import fs from 'fs';
import path from 'path';
import { hgRootOf, hgStatus } from './hg-status';
import { messageOf } from '../common/unknown-values';
import type { GraphLogger, GraphServiceInitContext } from './git-graph-service';
import { present } from '../common/present';
import { beatStatus, statusOnce } from './status-once';

type WatchContext = Pick<GraphServiceInitContext, 'send' | 'log' | 'repoWatchPollMs' | 'repoWatchDebounceMs' | 'repoWatchIdleSweepMs' | 'repoWatchStatusDebounceMs' | 'repoWatchStatusBeatMs' | 'repoWatchIdleMaxMs'>;

const CHANNEL = 'git-graph-repo-changed';
const times = { poll: 1500, debounce: 300, sweep: 5 * 60_000, status: 700, beat: 5000, idle: 15 * 60_000 };
let send: NonNullable<WatchContext['send']> = () => {};
let log: GraphLogger = console;

/** As git-graph-service's init: where the events go, and the timings (tests run them in milliseconds). */
function configureWatch(ctx: WatchContext): void {
  send = ctx.send ?? (() => {});
  log = ctx.log ?? console;
  times.poll = ctx.repoWatchPollMs ?? times.poll;
  times.debounce = ctx.repoWatchDebounceMs ?? times.debounce;
  times.sweep = ctx.repoWatchIdleSweepMs ?? times.sweep;
  times.status = ctx.repoWatchStatusDebounceMs ?? times.status;
  times.beat = ctx.repoWatchStatusBeatMs ?? times.beat;
  times.idle = ctx.repoWatchIdleMaxMs ?? times.idle;
}

interface WatchState {
  hgDir: string;
  /** The files whose change moves the graph, and those whose change may move the status. */
  graphFiles: string[];
  treeFiles: string[];
  graphMark: string;
  treeMark: string;
  timer: NodeJS.Timeout;
  debounceTimer: NodeJS.Timeout | undefined;
  /** When it ends, unless somebody asks for it before. */
  until: number;
  statusSignature: string | null;
  statusTimer: NodeJS.Timeout | undefined;
  /** The slow look of a working tree that is not watched (status-once.ts). */
  beatTimer: NodeJS.Timeout | undefined;
  statusRunning: boolean;
  statusAsked: number;
  treeWatcher: fs.FSWatcher | null;
}

const watches = new Map<string, WatchState>();
let idleSweepTimer: NodeJS.Timeout | null = null;

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function markOf(files: readonly string[]): string {
  return files
    .map((file) => {
      try {
        const stat = fs.statSync(file);
        return `${stat.mtimeMs}:${stat.size}`;
      } catch {
        return '';
      }
    })
    .join('|');
}

/** The two parents at the start of the dirstate, in either of its formats: an update changes only them. */
function parentsOf(hgDir: string): string {
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(path.join(hgDir, 'dirstate'));
  } catch {
    return '';
  }
  const v2 = bytes.subarray(0, 12).toString('latin1') === 'dirstate-v2\n';
  return (v2 ? bytes.subarray(12, 76) : bytes.subarray(0, 40)).toString('hex');
}

/** A shared repository (hg share) keeps its history, and may keep its bookmarks, in the one it shares from. */
function graphFilesOf(hgDir: string): string[] {
  const shared = readText(path.join(hgDir, 'sharedpath')).trim();
  const source = shared ? path.resolve(hgDir, shared) : hgDir;
  const marks = readText(path.join(hgDir, 'shared')).split('\n').includes('bookmarks') ? source : hgDir;
  return [path.join(marks, 'bookmarks'), ...['bookmarks.current', 'branch', 'localtags', 'shelved'].map((name) => path.join(hgDir, name)), ...['00changelog.i', 'phaseroots', 'obsstore', 'bookmarks'].map((name) => path.join(source, 'store', name))];
}

const graphMarkOf = (state: Pick<WatchState, 'hgDir' | 'graphFiles'>): string => `${markOf(state.graphFiles)}|${parentsOf(state.hgDir)}`;

function emit(folderPath: string, ...detail: unknown[]): void {
  try {
    send(CHANNEL, folderPath, ...detail);
  } catch {
    /* the window is gone */
  }
}

async function readWorkingTree(folderPath: string, state: WatchState): Promise<void> {
  let signature: string;
  try {
    signature = JSON.stringify(await hgStatus(folderPath));
  } catch (err) {
    log.info?.('[hg-graph] working tree status failed', messageOf(err));
    return;
  }
  if (watches.get(folderPath) !== state || signature === state.statusSignature) return;
  const first = state.statusSignature === null;
  state.statusSignature = signature;
  if (!first) emit(folderPath, { workingTree: true });
}

const checkWorkingTree = (folderPath: string): Promise<void> => statusOnce(watches, folderPath, readWorkingTree);

function scheduleStatus(folderPath: string, state: WatchState): void {
  clearTimeout(state.statusTimer);
  state.statusTimer = setTimeout(() => void checkWorkingTree(folderPath), times.status);
}

function pollOnce(folderPath: string): void {
  const state = watches.get(folderPath);
  if (!state) return;
  const graph = graphMarkOf(state);
  const tree = markOf(state.treeFiles);
  if (graph !== state.graphMark) {
    state.graphMark = graph;
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => emit(folderPath), times.debounce);
  }
  if (tree !== state.treeMark) {
    state.treeMark = tree;
    scheduleStatus(folderPath, state);
  }
}

/** An edit touches no file of .hg: where the system watches a tree (macOS, Windows) it asks for the status, else it is read on a slow beat. */
function watchWorkingTree(dir: string, state: WatchState): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    beatStatus(watches, dir, checkWorkingTree, times.beat);
    return;
  }
  try {
    const watcher = fs.watch(dir, { recursive: true, persistent: false }, (_event, filename) => {
      const name = String(filename);
      if (name === '.hg' || name.startsWith('.hg/') || name.startsWith('.hg\\')) return;
      scheduleStatus(dir, state);
    });
    state.treeWatcher = watcher;
    watcher.on('error', () => {
      watcher.close();
      state.treeWatcher = null;
    });
  } catch {
    state.treeWatcher = null;
  }
}

function stopRepoWatch(dir: string): void {
  // Only ever called for a folder that is watched: by the sweep and by stopAllRepoWatches.
  const state = present(watches.get(dir), dir);
  clearInterval(state.timer);
  clearTimeout(state.debounceTimer);
  clearTimeout(state.statusTimer);
  clearTimeout(state.beatTimer);
  state.treeWatcher?.close();
  watches.delete(dir);
}

function sweepIdleWatches(): void {
  for (const [folderPath, state] of watches) if (Date.now() > state.until) stopRepoWatch(folderPath);
}

function startRepoWatch(dir: string, root: string): void {
  const hgDir = path.join(root, '.hg');
  const graphFiles = graphFilesOf(hgDir);
  const treeFiles = [path.join(hgDir, 'dirstate'), path.join(hgDir, 'merge', 'state2')];
  const timer = setInterval(() => pollOnce(dir), times.poll);
  timer.unref();
  const state: WatchState = {
    hgDir,
    graphFiles,
    treeFiles,
    graphMark: graphMarkOf({ hgDir, graphFiles }),
    treeMark: markOf(treeFiles),
    timer,
    debounceTimer: undefined,
    until: 0,
    statusSignature: null,
    statusTimer: undefined,
    beatTimer: undefined,
    statusRunning: false,
    statusAsked: 0,
    treeWatcher: null,
  };
  watches.set(dir, state);
  void checkWorkingTree(dir); // the working tree's first status, which sends nothing
  watchWorkingTree(dir, state);
  if (!idleSweepTimer) {
    idleSweepTimer = setInterval(sweepIdleWatches, times.sweep);
    idleSweepTimer.unref();
  }
}

/**
 * Watch a repository while its History is looked at: each ask keeps it from being swept as idle. With `keepMs` it is
 * kept that long; who asked for longer keeps it.
 */
function ensureRepoWatch(dir: string, keepMs?: number): Promise<void> {
  const root = watches.has(dir) ? null : hgRootOf(dir);
  if (root) startRepoWatch(dir, root);
  const state = watches.get(dir);
  if (state) state.until = Math.max(state.until, Date.now() + (keepMs ?? times.idle));
  if (keepMs !== undefined) setTimeout(sweepIdleWatches, keepMs + 1).unref();
  return Promise.resolve();
}

function stopAllRepoWatches(): void {
  for (const folderPath of [...watches.keys()]) stopRepoWatch(folderPath);
  if (idleSweepTimer) {
    clearInterval(idleSweepTimer);
    idleSweepTimer = null;
  }
}

export { configureWatch, ensureRepoWatch, stopAllRepoWatches };
export type { WatchContext };
