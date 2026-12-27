// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// disk-usage.js — how much disk each project takes: its own folder and the
// folders attached to it, for the Task Manager's disk ring.
//
// Sizes come from `du -sk` (niced, several folders at a time, in the
// background); Windows, which has no du, walks the folder instead. A
// measurement can take a while on big repositories, so it is kept for half an
// hour and get() never waits for it: it answers with what it has and says
// whether it is measuring. children(dir) answers what is inside a folder (its
// ten largest entries, or as many as asked), for the legend to open one by one.
//
// Folders overlap: a project's checkouts sit inside its folder, an attached
// folder can hold another attached one, and one folder can be attached to
// several projects. A project's size counts each byte once; in the ring each
// folder is counted once over all projects (it goes to the largest project
// that has it), so the slices add up to what the projects really take.

import { execFile } from 'child_process';
import { promises as fsp, realpathSync, type Dirent } from 'fs';
import { availableParallelism } from 'os';
import { basename, isAbsolute, join, relative } from 'path';

/** A project as the measurement sees it. */
interface DiskProject {
  id: string | number;
  name: string;
  root: string;
  status?: string | null;
  folders?: string[];
}

/** One folder of a project in the legend. */
interface DiskFolder {
  path: string;
  name: string;
  bytes: number | null;
  isRoot: boolean;
  inside: string | null;
  alsoIn: string[];
}

interface DiskProjectSummary {
  id: string | number;
  name: string;
  status: string | null;
  bytes: number;
  ringBytes: number | undefined;
  folders: DiskFolder[];
}

interface DiskSummary {
  projects: DiskProjectSummary[];
  totalBytes: number;
}

interface DiskLog {
  warn?: (...args: unknown[]) => void;
}

type Measure = (dir: string) => Promise<number | null> | number | null;

interface DiskUsageOptions {
  listProjects: () => DiskProject[];
  measure?: Measure;
  /** Sizes of several folders at once; by default du over groups of them. */
  measureMany?: (dirs: string[]) => Promise<Map<string, number | null>>;
  /** The mount points of the disks: besides the projects' folders, what is inside them can be opened ("Other files"). */
  listMounts?: () => Promise<string[]> | string[];
  /** How many folders are measured at the same time. */
  concurrency?: number;
  maxAgeMs?: number;
  now?: () => number;
  log?: DiskLog | null;
}

export const MAX_AGE_MS = 30 * 60 * 1000;

// ---- The file system: real paths, how many things run at once, the size of a folder ----

const DU_TIMEOUT_MS = 10 * 60 * 1000;
const WALK_MAX_ENTRIES = 2_000_000;
/** Folders in one du: a folder with thousands of entries does not start thousands of processes. */
const DU_GROUP_MAX = 64;
/** Groups per worker: one that takes long does not hold the others back. */
const DU_GROUPS_PER_WORKER = 4;

/** How many du run at once: a few, so the computer stays usable while it measures. */
export function defaultConcurrency(): number {
  return Math.max(2, Math.min(8, Math.floor(availableParallelism() / 2)));
}

/** Runs `fn` over `items`, `limit` at a time; the results keep the order of the items. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  async function worker(): Promise<void> {
    for (const [index, item] of queue) results[index] = await fn(item, index);
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return results;
}

export function realPath(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

/** Whether `child` is `parent` or inside it. */
export function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const rel = relative(parent, child);
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel);
}

async function walkEntries(dir: string): Promise<Dirent[]> {
  try {
    return await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function fileSize(file: string): Promise<number> {
  try {
    return (await fsp.lstat(file)).size;
  } catch {
    return 0;
  }
}

/** Where there is no du: add up file sizes, without following links. */
export async function walkBytes(dir: string, maxEntries = WALK_MAX_ENTRIES): Promise<number> {
  let total = 0;
  let seen = 0;
  const stack = [dir];
  for (let current = stack.pop(); current !== undefined; current = stack.pop()) {
    for (const entry of await walkEntries(current)) {
      if (++seen > maxEntries) return total;
      const full = join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) total += await fileSize(full);
    }
  }
  return total;
}

/** The sizes (in bytes) a `du -sk` printed, by the path each is for. */
function parseDu(stdout: string): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const line of stdout.split('\n')) {
    const [kilobytes = '', ...name] = line.split('\t');
    if (name.length && /^\d+$/.test(kilobytes)) sizes.set(name.join('\t'), Number(kilobytes) * 1024);
  }
  return sizes;
}

/** One du over some folders. It exits non-zero when it cannot read part of a tree but still prints the total of what it could: the numbers count either way. */
function runDu(dirs: string[]): Promise<Map<string, number>> {
  return new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- nice and du are the system's, as the hooks' git
    execFile('nice', ['-n', '10', 'du', '-sk', '-x', '--', ...dirs], { timeout: DU_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (_error, stdout) => {
      resolve(parseDu(stdout));
    });
  });
}

/** The bytes a folder takes on disk, or null when it cannot be measured. */
export async function duBytes(dir: string): Promise<number | null> {
  if (process.platform === 'win32') return walkBytes(dir);
  return (await runDu([dir])).get(dir) ?? null;
}

function groupsOf(dirs: string[], concurrency: number): string[][] {
  const size = Math.min(DU_GROUP_MAX, Math.max(1, Math.ceil(dirs.length / (concurrency * DU_GROUPS_PER_WORKER))));
  const groups: string[][] = [];
  for (let i = 0; i < dirs.length; i += size) groups.push(dirs.slice(i, i + size));
  return groups;
}

/** The sizes of several folders, null for one that cannot be measured. */
export async function duMany(dirs: string[], concurrency = defaultConcurrency()): Promise<Map<string, number | null>> {
  const sizes = new Map<string, number | null>(dirs.map((dir) => [dir, null]));
  if (process.platform === 'win32') {
    const walked = await mapLimit(dirs, concurrency, async (dir): Promise<[string, number]> => [dir, await walkBytes(dir)]);
    for (const [dir, bytes] of walked) sizes.set(dir, bytes);
    return sizes;
  }
  for (const found of await mapLimit(groupsOf(dirs, concurrency), concurrency, runDu)) {
    for (const [dir, bytes] of found) sizes.set(dir, bytes);
  }
  return sizes;
}

// ---- What is inside a folder: its ten largest entries ----

/** One entry of a folder, for the legend's drill-down. */
export interface DiskEntry {
  path: string;
  name: string;
  bytes: number | null;
  isDir: boolean;
  /** A folder that holds a folder of a project: its size counts the project too. */
  hasProjects?: boolean;
}

/** The answer of children(): the largest entries of a folder, and what the rest adds up to. */
export interface DiskChildren {
  ok: boolean;
  path: string;
  entries: DiskEntry[];
  /** The entries that are not listed (smaller than the ones that are). */
  others: { count: number; bytes: number };
}

/** How children() is asked: `limit` comes from a window or a phone, so it can be anything. */
interface ChildrenAsk {
  force?: boolean;
  limit?: unknown;
}

type Sizes = (dirs: string[]) => Promise<Map<string, number | null>>;

export interface ChildrenOptions {
  /** The real paths of the folders of the projects. */
  folders: () => string[];
  /** The mount points of the disks: what is inside them can be opened too. */
  mounts: (() => Promise<string[]> | string[]) | undefined;
  /** The sizes of the folders in a list. */
  sizesOf: Sizes;
  now: () => number;
  /** How many entries are kept, over all the folders. */
  maxEntries?: number;
}

/** How many entries a folder shows when it is opened, if not asked for more. */
const CHILDREN_LIMIT = 10;
const CHILDREN_MAX_AGE_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const CACHE_MAX_ENTRIES = 100_000;
const FILE_STAT_CONCURRENCY = 64;
const NO_OTHERS = { count: 0, bytes: 0 };

function refused(dir: unknown): DiskChildren {
  return { ok: false, path: typeof dir === 'string' ? dir : '', entries: [], others: NO_OTHERS };
}

async function readEntries(dir: string): Promise<Dirent[] | null> {
  try {
    return await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
}

/** What a file takes on disk, as du counts it (blocks are 512 bytes; Windows has none). */
async function fileBytes(file: string): Promise<number | null> {
  try {
    const stats = await fsp.lstat(file);
    const blocks: number | undefined = process.platform === 'win32' ? undefined : stats.blocks;
    return blocks === undefined ? stats.size : blocks * 512;
  } catch {
    return null;
  }
}

async function entriesOf(real: string, dirents: Dirent[], sizesOf: Sizes): Promise<DiskEntry[]> {
  const dirs = dirents.filter((entry) => entry.isDirectory()).map((entry) => join(real, entry.name));
  const files = dirents.filter((entry) => entry.isFile()).map((entry) => join(real, entry.name));
  const [sizes, fileSizes] = await Promise.all([sizesOf(dirs), mapLimit(files, FILE_STAT_CONCURRENCY, fileBytes)]);
  return [...dirs.map((dir): DiskEntry => ({ path: dir, name: basename(dir), bytes: sizes.get(dir) ?? null, isDir: true })), ...files.map((file, i): DiskEntry => ({ path: file, name: basename(file), bytes: fileSizes.at(i) ?? null, isDir: false }))];
}

function limitOf(asked: unknown): number {
  return typeof asked === 'number' && Number.isInteger(asked) && asked > 0 ? asked : CHILDREN_LIMIT;
}

const largestFirst = (a: DiskEntry, b: DiskEntry): number => (b.bytes ?? -1) - (a.bytes ?? -1) || a.name.localeCompare(b.name);

function marked(entry: DiskEntry, known: string[]): DiskEntry {
  return entry.isDir && known.some((folder) => isWithin(folder, entry.path)) ? { ...entry, hasProjects: true } : entry;
}

/** Every entry of a folder, the largest first; null when it cannot be read. */
async function listChildren(real: string, sizesOf: Sizes): Promise<DiskEntry[] | null> {
  const dirents = await readEntries(real);
  return dirents && (await entriesOf(real, dirents, sizesOf)).sort(largestFirst);
}

/** The first `limit` entries, and what the rest adds up to. */
function firstOf(real: string, all: DiskEntry[], limit: number, known: string[]): DiskChildren {
  const rest = all.slice(limit);
  return { ok: true, path: real, entries: all.slice(0, limit).map((entry) => marked(entry, known)), others: { count: rest.length, bytes: rest.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0) } };
}

async function inMount(real: string, mounts: ChildrenOptions['mounts']): Promise<boolean> {
  if (!mounts) return false;
  try {
    return (await mounts()).some((mount) => {
      const root = realPath(mount);
      return root !== null && isWithin(real, root);
    });
  } catch {
    return false;
  }
}

/** The real path of `dir` when it is a folder of a project or on a disk, else null. */
async function openable(dir: unknown, known: string[], mounts: ChildrenOptions['mounts']): Promise<string | null> {
  if (typeof dir !== 'string' || !isAbsolute(dir)) return null;
  const real = realPath(dir);
  if (real === null) return null;
  return known.some((folder) => isWithin(real, folder)) || (await inMount(real, mounts)) ? real : null;
}

/**
 * children(dir, { force, limit }) answers the largest entries of a folder of a
 * project, or of a disk: ten, or `limit`, biggest first, with what the others
 * add up to. Any other path is refused. What was measured is kept for ten
 * minutes, so asking for more entries does not measure again; `force` does,
 * and forget() drops it all.
 */
export function createChildren({ folders, mounts, sizesOf, now, maxEntries = CACHE_MAX_ENTRIES }: ChildrenOptions) {
  const cache = new Map<string, { at: number; all: DiskEntry[] }>();
  const running = new Map<string, Promise<DiskEntry[] | null>>();

  function remember(real: string, all: DiskEntry[]): void {
    const kept = [...cache.values()].reduce((sum, folder) => sum + folder.all.length, all.length);
    if (cache.size >= CACHE_MAX || kept > maxEntries) cache.clear();
    cache.set(real, { at: now(), all });
  }

  function measure(real: string): Promise<DiskEntry[] | null> {
    const pending = running.get(real);
    if (pending) return pending;
    const job = listChildren(real, sizesOf)
      .then((all) => {
        if (all) remember(real, all);
        return all;
      })
      .finally(() => {
        running.delete(real);
      });
    running.set(real, job);
    return job;
  }

  async function children(dir: unknown, { force = false, limit }: ChildrenAsk = {}): Promise<DiskChildren> {
    const known = folders();
    const real = await openable(dir, known, mounts);
    if (real === null) return refused(dir);
    const cached = cache.get(real);
    const all = !force && cached && now() - cached.at < CHILDREN_MAX_AGE_MS ? cached.all : await measure(real);
    return all ? firstOf(real, all, limitOf(limit), known) : refused(real);
  }

  return {
    children,
    forget: () => {
      cache.clear();
    },
  };
}

// ---- The projects' sizes ----

/**
 * From projects ({ id, name, root, folders: [path] }) and the size of each
 * real folder path to what the ring and its legend show. Resolves
 * { projects: [{ id, name, bytes, ringBytes, folders }], totalBytes }, the
 * largest project first.
 */
export function summarize(projects: DiskProject[], sizes: Map<string, number | null>): DiskSummary {
  const list = projects.map((project) => {
    const reals: string[] = [];
    for (const p of [project.root, ...(project.folders || [])]) {
      const real = realPath(p);
      if (real && !reals.includes(real)) reals.push(real);
    }
    const tops = reals.filter((real) => !reals.some((other) => other !== real && isWithin(real, other)));
    const bytes = tops.reduce((sum, real) => sum + (sizes.get(real) || 0), 0);
    return { project, reals, tops, bytes };
  });

  // Each folder once over all projects: to the largest project that has it.
  const everything = [...new Set(list.flatMap((item) => item.reals))];
  const globalTops = everything.filter((real) => !everything.some((other) => other !== real && isWithin(real, other)));
  const ring = new Map(list.map((item) => [item.project.id, 0]));
  for (const top of globalTops) {
    const owner = list.filter((item) => item.reals.includes(top)).sort((a, b) => b.bytes - a.bytes)[0];
    if (owner) ring.set(owner.project.id, Number(ring.get(owner.project.id)) + (sizes.get(top) || 0));
  }

  const result = list.map(({ project, reals, bytes }) => {
    const rootReal = realPath(project.root);
    const folders = reals.map((real) => {
      const container = reals.find((other) => other !== real && isWithin(real, other));
      const alsoIn = list.filter((other) => other.project.id !== project.id && other.reals.some((r) => isWithin(real, r))).map((other) => other.project.name);
      return { path: real, name: basename(real) || real, bytes: sizes.get(real) ?? null, isRoot: real === rootReal, inside: container ? basename(container) || container : null, alsoIn };
    });
    return { id: project.id, name: project.name, status: project.status || null, bytes, ringBytes: ring.get(project.id), folders };
  });
  result.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  const totalBytes = globalTops.reduce((sum, real) => sum + (sizes.get(real) || 0), 0);
  return { projects: result, totalBytes };
}

/** The real path of every folder of the projects, each once. */
function projectFolders(projects: DiskProject[]): string[] {
  const reals = new Set<string>();
  for (const project of projects) {
    for (const p of [project.root, ...(project.folders || [])]) {
      const real = realPath(p);
      if (real) reals.add(real);
    }
  }
  return [...reals];
}

/** The size of each folder, several at a time; one that fails counts as unknown. */
async function measureAll(dirs: string[], measure: Measure, concurrency: number, log: DiskLog | null): Promise<Map<string, number | null>> {
  const sizes = new Map<string, number | null>();
  await mapLimit(dirs, concurrency, async (dir) => {
    try {
      sizes.set(dir, await measure(dir));
    } catch (err) {
      log?.warn?.('[disk-usage]', dir, err);
      sizes.set(dir, null);
    }
  });
  return sizes;
}

/**
 * listProjects() gives [{ id, name, root, status, folders: [path] }].
 * get({ force }) answers at once: { ok, measuring, measuredAt, projects,
 * totalBytes }, starting a measurement when there is none or it is old.
 * children(dir) answers the largest entries of a folder of a project or of a
 * disk (listMounts), at the time it is asked.
 */
export function createDiskUsage({ listProjects, measure, measureMany, listMounts, concurrency = defaultConcurrency(), maxAgeMs = MAX_AGE_MS, now = Date.now, log = null }: DiskUsageOptions) {
  let result: DiskSummary | null = null;
  let measuredAt = 0;
  let running: Promise<void> | null = null;
  // Without a measure of its own, folders go to du in groups; a test's measure is called one by one.
  const sizesOf = measureMany || (measure ? (dirs: string[]) => measureAll(dirs, measure, concurrency, log) : (dirs: string[]) => duMany(dirs, concurrency));
  const lister = createChildren({ folders: () => projectFolders(listProjects()), mounts: listMounts, sizesOf, now });

  async function run() {
    const projects = listProjects();
    // A folder's own size is shown in the legend, so each folder is measured once.
    result = summarize(projects, await measureAll(projectFolders(projects), measure || duBytes, concurrency, log));
    measuredAt = now();
    // What was listed before belongs to the old measurement.
    lister.forget();
  }

  function start(): Promise<void> {
    if (!running) {
      running = run()
        .catch((err: unknown) => {
          log?.warn?.('[disk-usage] measuring failed', err);
        })
        .finally(() => {
          running = null;
        });
    }
    return running as Promise<void>;
  }

  function get({ force = false }: { force?: boolean } = {}) {
    if (force || !result || now() - measuredAt > maxAgeMs) void start();
    return { ok: true, measuring: !!running, measuredAt: measuredAt || null, projects: result ? result.projects : null, totalBytes: result ? result.totalBytes : null };
  }

  /** For tests and callers that can wait: resolves when no measurement runs. */
  function idle(): Promise<void> {
    return running || Promise.resolve();
  }

  return { get, idle, children: lister.children };
}
