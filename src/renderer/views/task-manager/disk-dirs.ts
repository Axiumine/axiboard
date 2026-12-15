// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders opened in the Task Manager's disk legend: each one's ten largest
// entries, read through get-disk-folder-children while the legend shows
// "Measuring…". An answer is kept for a while; a folder is read again after
// "Measure again".
import type { DiskDirState, DiskEntry } from './types';

/** A legend row that opens a folder has this id: dir:<path>. */
export const DIR_PREFIX = 'dir:';
/** The legend row of the "Other files" slice of the first disk: it opens the disk's mount point. */
export const OTHER_FILES_ID = 'disk:other-files';

/** The folder a legend row opens: a folder row, or "Other files" (the disk's mount point). */
export function dirOfRow(id: string, mount: string | null): string | null {
  if (id.startsWith(DIR_PREFIX)) return id.slice(DIR_PREFIX.length);
  return id === OTHER_FILES_ID ? mount : null;
}

/** Whether the row that opens `dir` is open. */
export function isDirOpen(open: ReadonlySet<string>, dir: string, mount: string | null): boolean {
  return open.has(`${DIR_PREFIX}${dir}`) || (open.has(OTHER_FILES_ID) && dir === mount);
}

type Others = { count: number; bytes: number };
type Answer = { ok: boolean; entries?: DiskEntry[]; others?: Others };
/** Asks for a folder's entries; undefined when the window cannot ask. */
type Ask = (dir: string, again: boolean) => Promise<Answer | null> | undefined;

const NO_OTHERS: Others = { count: 0, bytes: 0 };
/** How long the entries of an opened folder are kept before they are read again. */
const FRESH_MS = 10 * 60 * 1000;

const failed = (): DiskDirState => ({ status: 'error', entries: [], others: NO_OTHERS, at: Date.now() });

/** Whether what is known of a folder needs no new reading: it is being read, or it is recent. */
function isCurrent(state: DiskDirState | undefined): boolean {
  if (!state) return false;
  return state.status === 'loading' || (state.status === 'ready' && Date.now() - state.at < FRESH_MS);
}

/** A folder being read again keeps what it listed meanwhile. */
function loadingFrom(before: DiskDirState | undefined): DiskDirState {
  return { status: 'loading', entries: before?.entries ?? [], others: before?.others ?? NO_OTHERS, at: before?.at ?? 0 };
}

export class DiskDirs {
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

  /** Reads a folder; a recent answer, or one being read, stays. `again` reads it anew. */
  async load(dir: string, again = false): Promise<void> {
    const before = this.dirs.get(dir);
    if (!again && isCurrent(before)) return;
    this.dirs.set(dir, loadingFrom(before));
    const next = await this.read(dir, again);
    // "Measure again" may have dropped it while it was read.
    if (!this.dirs.has(dir)) return;
    this.dirs.set(dir, next);
    this.changed();
  }

  private async read(dir: string, again: boolean): Promise<DiskDirState> {
    try {
      const answer = await this.ask(dir, again);
      if (!answer?.ok) return failed();
      return { status: 'ready', entries: answer.entries ?? [], others: answer.others ?? NO_OTHERS, at: Date.now() };
    } catch {
      return failed();
    }
  }

  /** After "Measure again": the folders that are open are read again, the others forgotten. */
  async refresh(isOpen: (dir: string) => boolean): Promise<void> {
    const open: string[] = [];
    for (const dir of [...this.dirs.keys()]) {
      if (isOpen(dir)) open.push(dir);
      else this.dirs.delete(dir);
    }
    await Promise.all(open.map(dir => this.load(dir, true)));
  }
}
