// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opens under the Task Manager's disk ring, on the desktop and on the
// phone: a project's folders, the projects behind "N other projects", and the
// disk under "Other files". A folder opens to its ten largest entries
// (get-disk-folder-children), "N more" to the next hundred, and each folder in
// them opens in turn, as deep as the user goes.
//
// Each row that opens has an id, and the set of the open ones is the caller's:
//   dir:<path>            a folder
//   more:<count>:<path>   the entries of a folder past the first <count>
//   project:<id>          a project behind "N other projects"
//   disk:other-files      the slice "Other files": the disk's mount point

import type { ProjectFolderSize, ProjectSize, Slice } from './usage-chart';

/** One entry of a folder. */
export type DiskEntry = {
  path: string;
  name: string;
  /** null: it could not be measured. */
  bytes: number | null;
  isDir: boolean;
  /** A folder that holds a folder of a project: its size counts the project too. */
  hasProjects?: boolean;
};

type Others = { count: number; bytes: number };

/** The answer of get-disk-folder-children: the largest entries, and what the others add up to. */
export type DiskFolderAnswer = { ok: boolean; path?: string; entries?: DiskEntry[]; others?: Others };

/** An opened folder: being read, or the entries read so far. */
export type DiskDirState = {
  status: 'loading' | 'ready' | 'error';
  entries: DiskEntry[];
  /** The entries that were not read. */
  others: Others;
  /** How many entries were asked for. */
  limit: number;
  /** When the entries were read. */
  at: number;
};

/** What the rows depend on: the ids of the open ones, the folders read, and the mount point of the ring's disk. */
export type DiskView = { open: ReadonlySet<string>; dirs: ReadonlyMap<string, DiskDirState>; mount: string | null };

/** A row under a slice. */
export type DiskRow = {
  key: string;
  name: string;
  /** undefined: no size to show; null: it could not be measured. */
  bytes: number | null | undefined;
  note: string;
  /** The whole path, where there is one. */
  title: string;
  depth: number;
  /** The id of what the row opens, when it opens. */
  opens: string | null;
  open: boolean;
};

/** Asks for the `limit` largest entries of a folder; undefined when nobody can be asked. */
type Ask = (dir: string, again: boolean, limit: number) => Promise<DiskFolderAnswer | null> | undefined;

const DIR_PREFIX = 'dir:';
const OTHER_FILES_ID = 'disk:other-files';
const MORE_PREFIX = 'more:';
/** How many entries a folder opens to, and how many each "N more" adds. */
const FIRST = 10;
const NEXT = 100;
const NO_OTHERS: Others = { count: 0, bytes: 0 };
/** How long the entries of an opened folder are kept before they are read again. */
const FRESH_MS = 10 * 60 * 1000;

// ---- The rows' ids ----

const moreId = (dir: string, from: number): string => `${MORE_PREFIX}${String(from)}:${dir}`;

/** The folder a row opens, or opens more of; null for a row that opens something else. */
function dirOfRow(id: string, mount: string | null): string | null {
  if (id.startsWith(DIR_PREFIX)) return id.slice(DIR_PREFIX.length);
  if (id.startsWith(MORE_PREFIX)) return id.slice(id.indexOf(':', MORE_PREFIX.length) + 1);
  return id === OTHER_FILES_ID ? mount : null;
}

function isDirOpen(open: ReadonlySet<string>, dir: string, mount: string | null): boolean {
  return open.has(`${DIR_PREFIX}${dir}`) || (open.has(OTHER_FILES_ID) && dir === mount);
}

/** How many entries of a folder are to be shown: the first ones, and the next ones for each "N more" that is open. */
function entriesShown(open: ReadonlySet<string>, dir: string): number {
  let count = FIRST;
  while (open.has(moreId(dir, count))) count += NEXT;
  return count;
}

// ---- The folders read ----

/** Whether what is known of a folder needs no new reading: all that is asked is being read, or is recent. */
function isCurrent(state: DiskDirState | undefined, limit: number): boolean {
  if (!state || state.limit < limit) return false;
  return state.status === 'loading' || (state.status === 'ready' && Date.now() - state.at < FRESH_MS);
}

/** A folder being read again keeps what it listed meanwhile. */
function loadingFrom(before: DiskDirState | undefined, limit: number): DiskDirState {
  return { status: 'loading', entries: before?.entries ?? [], others: before?.others ?? NO_OTHERS, limit, at: before?.at ?? 0 };
}

/** The folders opened so far. `changed` says when an answer came. */
class DiskDirs {
  private readonly dirs = new Map<string, DiskDirState>();
  private readonly ask: Ask;
  private readonly changed: () => void;

  constructor(ask: Ask, changed: () => void) {
    this.ask = ask;
    this.changed = changed;
  }

  /** The folders read so far, by path. */
  snapshot(): ReadonlyMap<string, DiskDirState> {
    return new Map(this.dirs);
  }

  /** Reads the `limit` largest entries of a folder; a recent answer, or one being read, stays. `again` reads it anew. */
  async load(dir: string, limit = FIRST, again = false): Promise<void> {
    const before = this.dirs.get(dir);
    if (!again && isCurrent(before, limit)) return;
    const loading = loadingFrom(before, limit);
    this.dirs.set(dir, loading);
    const next = await this.read(dir, limit, again);
    // "Measure again" may have dropped it while it was read, or more of it was asked for since.
    if (this.dirs.get(dir) !== loading) return;
    this.dirs.set(dir, next);
    this.changed();
  }

  private async read(dir: string, limit: number, again: boolean): Promise<DiskDirState> {
    const answer = await Promise.resolve(this.ask(dir, again, limit)).catch(() => null);
    const read = { limit, at: Date.now() };
    if (!answer?.ok) return { status: 'error', entries: [], others: NO_OTHERS, ...read };
    return { status: 'ready', entries: answer.entries ?? [], others: answer.others ?? NO_OTHERS, ...read };
  }

  /** After "Measure again": the folders that are open are read again, as far as they are, and the others forgotten. */
  async refresh(open: ReadonlySet<string>, mount: string | null): Promise<void> {
    const dirs = [...this.dirs.keys()].filter((dir) => isDirOpen(open, dir, mount));
    for (const dir of [...this.dirs.keys()]) if (!dirs.includes(dir)) this.dirs.delete(dir);
    await Promise.all(dirs.map((dir) => this.load(dir, entriesShown(open, dir), true)));
  }
}

// ---- The rows ----

/** A line that is not an entry: "Measuring…", "Could not read it", "Empty". */
const statusRow = (dir: string, name: string, depth: number): DiskRow => ({ key: `${dir}|status`, name, bytes: undefined, note: '', title: '', depth, opens: null, open: false });

function statusLabel(state: DiskDirState): string {
  if (state.status === 'loading') return 'Measuring…';
  return state.status === 'error' ? 'Could not read it' : 'Empty';
}

/** A row that opens a folder, and what is under it. */
function folderRows(view: DiskView, dir: string, row: Omit<DiskRow, 'title' | 'opens' | 'open'>): [DiskRow, ...DiskRow[]] {
  const opens = `${DIR_PREFIX}${dir}`;
  const open = view.open.has(opens);
  return [{ ...row, title: dir, opens, open }, ...(open ? insideRows(view, dir, row.depth + 1) : [])];
}

function entryRows(view: DiskView, { path, name, bytes, isDir, hasProjects }: DiskEntry, depth: number): DiskRow[] {
  const row = { key: path, name, bytes, note: hasProjects ? 'includes projects' : '', depth };
  return isDir ? folderRows(view, path, row) : [{ ...row, title: path, opens: null, open: false }];
}

/** The entries of a folder from one on: the first ones, or the next ones under an "N more" that is open. */
function pageRows(view: DiskView, dir: string, state: DiskDirState, { from, depth }: { from: number; depth: number }): DiskRow[] {
  const end = from ? from + NEXT : FIRST;
  const rows = state.entries.slice(from, end).flatMap((entry) => entryRows(view, entry, depth));
  const rest = state.entries.slice(end);
  const count = state.others.count + rest.length;
  if (!count) return rows;
  const opens = moreId(dir, end);
  const open = view.open.has(opens);
  const bytes = rest.reduce((sum, entry) => sum + (entry.bytes ?? 0), state.others.bytes);
  rows.push({ key: opens, name: `${String(count)} more`, bytes, note: '', title: '', depth, opens, open });
  if (!open) return rows;
  return [...rows, ...(rest.length ? pageRows(view, dir, state, { from: end, depth }) : [statusRow(dir, statusLabel(state), depth)])];
}

/** What an opened folder holds. */
function insideRows(view: DiskView, dir: string, depth: number): DiskRow[] {
  const state = view.dirs.get(dir);
  if (!state) return [];
  return state.entries.length ? pageRows(view, dir, state, { from: 0, depth }) : [statusRow(dir, statusLabel(state), depth)];
}

function folderNote(folder: ProjectFolderSize): string {
  const notes: string[] = [];
  if (folder.isRoot) notes.push('project folder');
  if (folder.inside) notes.push(`inside ${folder.inside}`);
  if (folder.alsoIn.length) notes.push(`also in ${folder.alsoIn.join(', ')}`);
  return notes.join(' · ');
}

/** A project's folders. One can be inside another, or in two projects: the rows under each have keys of their own. */
function projectRows(view: DiskView, project: ProjectSize, depth: number): DiskRow[] {
  return project.folders.flatMap((folder, i) => {
    const key = `${project.id}|${String(i)}`;
    const [row, ...inside] = folderRows(view, folder.path, { key, name: folder.name, bytes: folder.bytes, note: folderNote(folder), depth });
    return [row, ...inside.map((under) => ({ ...under, key: `${key}|${under.key}` }))];
  });
}

/** A project behind "N other projects": it opens to its folders, as the ones drawn one by one do. */
function otherProjectRows(view: DiskView, project: ProjectSize): DiskRow[] {
  const opens = `project:${project.id}`;
  const open = view.open.has(opens);
  const row = { key: opens, name: project.name, bytes: project.bytes, note: '', title: '', depth: 0, opens, open };
  return [row, ...(open ? projectRows(view, project, 1) : [])];
}

/**
 * The rows under a slice of the disk ring, or null when it has none: a
 * project's folders, the projects behind "N other projects", or the disk
 * under "Other files".
 */
function diskSliceRows(slice: Pick<Slice, 'kind' | 'project' | 'projects'>, view: DiskView): DiskRow[] | null {
  if (slice.project) return projectRows(view, slice.project, 0);
  if (slice.projects) return slice.projects.flatMap((project) => otherProjectRows(view, project));
  return slice.kind === 'other-files' && view.mount ? insideRows(view, view.mount, 0) : null;
}

// ---- What is open ----

/** The rows that are open, and the folders read so far. It changes as a whole, so a screen can watch it. */
type DiskSnapshot = Pick<DiskView, 'open' | 'dirs'>;

/** What is open under the disk ring: a store a screen subscribes to. */
class DiskTree {
  private readonly dirs: DiskDirs;
  private readonly listeners = new Set<() => void>();
  private snapshot: DiskSnapshot = { open: new Set(), dirs: new Map() };

  constructor(ask: Ask) {
    this.dirs = new DiskDirs(ask, () => this.draw(this.snapshot.open));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): DiskSnapshot => this.snapshot;

  /** Opens or closes what a row opens, and reads the folder it needs. */
  toggle(id: string, mount: string | null): void {
    const open = new Set(this.snapshot.open);
    if (!open.delete(id)) {
      open.add(id);
      const dir = dirOfRow(id, mount);
      if (dir) void this.dirs.load(dir, entriesShown(open, dir));
    }
    this.draw(open);
  }

  /** After "Measure again": the open folders are read again, the others forgotten. */
  async refresh(mount: string | null): Promise<void> {
    const reading = this.dirs.refresh(this.snapshot.open, mount);
    this.draw(this.snapshot.open);
    await reading;
  }

  private draw(open: ReadonlySet<string>): void {
    this.snapshot = { open, dirs: this.dirs.snapshot() };
    for (const listener of this.listeners) listener();
  }
}

/** The rows with a computer too old to list a folder: what is in them is all there is. */
const withoutFolders = (rows: DiskRow[]): DiskRow[] => rows.map((row) => (row.opens?.startsWith(DIR_PREFIX) ? { ...row, opens: null } : row));

export { DiskDirs, DiskTree, diskSliceRows, dirOfRow, entriesShown, projectRows, withoutFolders };
export type { DiskSnapshot };
