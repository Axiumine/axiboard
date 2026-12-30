// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-scan.js — the git repositories inside the first folder picked for a new
// project (submodules, clones, checkouts of other repositories), at any depth,
// so the New project dialog can offer them beside it.
//
// The walk is asynchronous, so the window stays usable, and never follows a
// link. Dependency, build and cache folders are not searched: those named below,
// hidden ones, and any folder marked as a cache (CACHEDIR.TAG) or as a Python
// environment (pyvenv.cfg). A submodule named in a .gitmodules is looked for
// wherever it is.

import fs from 'fs';
import path from 'path';
import * as git from './git';
import { withoutTrailing } from './knowledge-text';

export type RepositoryKind = 'submodule' | 'checkout' | 'clone';

export interface RepositoryEntry {
  path: string;
  rel: string;
  kind: RepositoryKind;
}

export interface FindRepositoriesOptions {
  maxDirs?: number;
  maxRepos?: number;
  timeMs?: number;
}

export type FindRepositoriesResult = { ok: false; error: string } | { ok: true; repos: RepositoryEntry[]; limited: boolean };

interface GitEntryInfo {
  isFile: boolean;
  gitDir: string;
  common: string | null;
}

interface FoundRepository extends GitEntryInfo {
  dir: string;
  isSubmodule: boolean;
}

interface WalkItem {
  dir: string;
  passing: boolean;
}

/** What one walk knows so far. */
interface Walk {
  root: string;
  // Declared submodules, and the folders on the way to them.
  submodules: Set<string>;
  wayToSubmodule: Set<string>;
  found: FoundRepository[];
  // The root's own git directory, so its worktrees are known as its own.
  rootGit: GitEntryInfo | null;
  // `passing`: a folder that is skipped, read only to reach a submodule inside it.
  queue: WalkItem[];
}

export const SKIP_DIRS: Set<string> = new Set(['node_modules', 'bower_components', 'jspm_packages', 'vendor', 'Pods', 'deps', '_build', 'dist', 'build', 'out', 'target', 'obj', 'coverage', 'DerivedData', 'venv', '__pycache__', '__pypackages__', 'cache', 'Cache', 'Caches']);
const SKIP_MARKERS = new Set(['CACHEDIR.TAG', 'pyvenv.cfg']);
// A walk that reaches MAX_DIRS or TIME_MS stops; the list holds at most
// MAX_REPOS. Either way the answer says it is not whole (`limited`).
const MAX_DIRS = 200000;
const MAX_REPOS = 200;
const TIME_MS = 20000;
// Folders read at the same time.
const BATCH = 32;

async function realPath(p: string): Promise<string> {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return path.resolve(p);
  }
}

/** What ends a line of a `.git` file. */
const LINE_END = /[\n\r\u2028\u2029]/;

/**
 * The folder a `.git` file names after a "gitdir:" that starts a line, without the blanks around it; null without one.
 * Of a name that is all blanks, the last one that ends no line is left, which leads nowhere.
 */
function namedGitDir(text: string): string | null {
  const mark = /^gitdir:/m.exec(text);
  if (!mark) return null;
  const rest = text.slice(mark.index + mark[0].length);
  const named = rest.trimStart();
  if (!named) return rest.replace(/[\n\r\u2028\u2029]/g, '').slice(-1) || null;
  const end = named.search(LINE_END);
  return (end < 0 ? named : named.slice(0, end)).trimEnd();
}

/**
 * The git directory of the checkout in `dir`, or null when its .git entry is not
 * one (empty, or pointing nowhere). `common` is set for a linked worktree: the
 * git directory it shares with its repository.
 */
async function readGitEntry(dir: string): Promise<GitEntryInfo | null> {
  const entry = path.join(dir, '.git');
  try {
    const isFile = (await fs.promises.lstat(entry)).isFile();
    let gitDir = entry;
    if (isFile) {
      const named = namedGitDir(await fs.promises.readFile(entry, 'utf8'));
      if (named === null) return null;
      gitDir = path.resolve(dir, named);
    }
    await fs.promises.access(path.join(gitDir, 'HEAD'));
    let common: string | null = null;
    if (isFile) {
      const shared = await fs.promises.readFile(path.join(gitDir, 'commondir'), 'utf8').catch(() => '');
      if (shared.trim()) common = await realPath(path.resolve(gitDir, shared.trim()));
    }
    return { isFile, gitDir: await realPath(gitDir), common };
  } catch {
    return readHgEntry(dir);
  }
}

/** The same for a Mercurial repository: a share's store is its source's, as a linked worktree's is. */
async function readHgEntry(dir: string): Promise<GitEntryInfo | null> {
  const entry = path.join(dir, '.hg');
  try {
    if (!(await fs.promises.lstat(entry)).isDirectory()) return null;
    const shared = await fs.promises.readFile(path.join(entry, 'sharedpath'), 'utf8').catch(() => '');
    const common = shared.trim() ? await realPath(path.resolve(entry, shared.trim())) : null;
    return { isFile: common !== null, gitDir: await realPath(entry), common };
  } catch {
    return null;
  }
}

/** Whether a folder's entry makes it a repository. */
const isRepoEntry = (entry: fs.Dirent): boolean => entry.name === '.git' || entry.name === '.hg';

/** The folders the .gitmodules of `dir` names, as absolute paths inside it. */
async function submodulePaths(dir: string): Promise<string[]> {
  let out: string;
  try {
    // -z: each entry is "key\nvalue\0" (a submodule's name, in its key, may hold spaces).
    out = await git.runRaw(['config', '-z', '-f', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$'], dir);
  } catch {
    return [];
  }
  const paths: string[] = [];
  for (const entry of out.split('\0')) {
    const nl = entry.indexOf('\n');
    const rel = nl >= 0 ? withoutTrailing(entry.slice(nl + 1).trim(), '/') : '';
    if (rel && !path.isAbsolute(rel) && !rel.split('/').includes('..')) paths.push(path.join(dir, ...rel.split('/')));
  }
  return paths;
}

/** Notes the submodules that the .gitmodules of `dir` names, and the folders on the way to them. */
async function noteSubmodules(walk: Walk, dir: string): Promise<void> {
  const inside = path.join(dir, path.sep);
  for (const sub of await submodulePaths(dir)) {
    walk.submodules.add(sub);
    for (let p = sub; p.startsWith(inside) && p !== dir; p = path.dirname(p)) walk.wayToSubmodule.add(p);
  }
}

/** Notes the repository in `dir`, when its .git or .hg entry is one. */
async function noteRepository(walk: Walk, dir: string, isSubmodule: boolean, entries: fs.Dirent[]): Promise<void> {
  const info = await readGitEntry(dir);
  if (!info) return;
  if (dir === walk.root) walk.rootGit = info;
  else walk.found.push({ dir, isSubmodule, ...info });
  if (entries.some((e) => e.name === '.gitmodules')) await noteSubmodules(walk, dir);
}

/** Puts in the queue the folders inside `dir` that the walk still reads. */
function queueChildren(walk: Walk, { dir, passing }: WalkItem, entries: fs.Dirent[]): void {
  for (const entry of entries) {
    // A link's dirent is not a directory: links are never followed.
    if (!entry.isDirectory() || entry.name === '.git') continue;
    const child = path.join(dir, entry.name);
    if (walk.submodules.has(child)) walk.queue.push({ dir: child, passing: false });
    else if (passing || SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) {
      if (walk.wayToSubmodule.has(child)) walk.queue.push({ dir: child, passing: true });
    } else walk.queue.push({ dir: child, passing: false });
  }
}

async function visit(walk: Walk, { dir, passing }: WalkItem): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const isSubmodule = walk.submodules.has(dir);
  let passedThrough = passing;
  if (dir !== walk.root && !isSubmodule && !passing && entries.some((e) => SKIP_MARKERS.has(e.name))) {
    if (!walk.wayToSubmodule.has(dir)) return;
    passedThrough = true;
  }
  if (!passedThrough && entries.some(isRepoEntry)) await noteRepository(walk, dir, isSubmodule, entries);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  queueChildren(walk, { dir, passing: passedThrough }, entries);
}

/** Reads the folders of the queue, BATCH at a time; true when a limit ended it before the last one. */
async function runWalk(walk: Walk, maxDirs: number, deadline: number): Promise<boolean> {
  let next = 0;
  while (next < walk.queue.length) {
    if (next >= maxDirs || Date.now() > deadline) return true;
    const batch = walk.queue.slice(next, Math.min(next + BATCH, maxDirs));
    next += batch.length;
    // A folder that never answers (a mount gone dead) ends the walk at the deadline too.
    let timer: NodeJS.Timeout | undefined;
    const late = await Promise.race([
      Promise.all(batch.map((item) => visit(walk, item))).then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), Math.max(0, deadline - Date.now()));
      }),
    ]);
    clearTimeout(timer);
    if (late) return true;
  }
  return false;
}

function kindOf({ isSubmodule, isFile }: FoundRepository): RepositoryKind {
  if (isSubmodule) return 'submodule';
  return isFile ? 'checkout' : 'clone';
}

/** What the walk found, but the worktrees of repositories it already has, sorted by `rel`. */
function repositoriesOf({ root, rootGit, found }: Walk): RepositoryEntry[] {
  const own = new Set(found.filter((r) => !r.common).map((r) => r.gitDir));
  if (rootGit) own.add(rootGit.common || rootGit.gitDir);
  return found
    .filter((r) => !(r.common && own.has(r.common)))
    .map((r): RepositoryEntry => ({
      path: r.dir,
      rel: path.relative(root, r.dir).split(path.sep).join('/'),
      kind: kindOf(r),
    }))
    .sort((a, b) => a.rel.localeCompare(b.rel));
}

/**
 * The repositories below `folderPath`: { ok, repos: [{ path, rel, kind }], limited },
 * sorted by `rel` (the path from the folder, with "/"). `kind` is 'submodule',
 * 'checkout' (its .git is a file) or 'clone'. A worktree of the folder's own
 * repository, or of one found in the walk, is the same repository and is left out.
 */
export async function findRepositories(folderPath: unknown, { maxDirs = MAX_DIRS, maxRepos = MAX_REPOS, timeMs = TIME_MS }: FindRepositoriesOptions = {}): Promise<FindRepositoriesResult> {
  if (typeof folderPath !== 'string' || !path.isAbsolute(folderPath)) return { ok: false, error: 'Folder path must be absolute' };
  const root = path.resolve(folderPath);
  const deadline = Date.now() + timeMs;
  const walk: Walk = { root, submodules: new Set(), wayToSubmodule: new Set(), found: [], rootGit: null, queue: [{ dir: root, passing: false }] };
  const limited = await runWalk(walk, maxDirs, deadline);
  const repos = repositoriesOf(walk);
  return { ok: true, repos: repos.slice(0, maxRepos), limited: limited || repos.length > maxRepos };
}
