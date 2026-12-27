// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rejected entries that are over and that the program keeps listed for good: one whose time ran out and that a later
// commit took the place of, or that the user took out. It neither removes nor cancels an abandoned entry, so Axiboard
// remembers them beside the queue's own files and reads them as withdrawn.

import fs from 'fs';
import path from 'path';
import { isList } from '../../common/unknown-values';
import type { QueueEntry } from './engine';
import type { RunGit } from './worktree-git';

const FILE = 'axiboard-dropped.json';
const KEPT = 500;

async function fileOf(git: RunGit, folder: string): Promise<string | null> {
  const { code, stdout } = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder);
  return code === 0 ? path.join(stdout.trim(), 'mq', FILE) : null;
}

function readIds(file: string): string[] {
  try {
    const ids: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isList(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function write(file: string, ids: string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(ids.slice(-KEPT)));
}

const isAbandoned = (entry: QueueEntry): boolean => entry.state === 'rejected' && entry.reason === 'abandoned';

export interface Dropped {
  /** The entries with the dropped ones read as withdrawn. */
  read(folder: string, entries: QueueEntry[]): Promise<QueueEntry[]>;
  /** Drops the entry when it is one that was abandoned; false when it is not. */
  drop(folder: string, entries: readonly QueueEntry[], id: string): Promise<boolean>;
  /** A commit that is sent again is an entry again. */
  restore(folder: string, id: string): Promise<void>;
}

export function droppedEntries(git: RunGit): Dropped {
  return {
    async read(folder, entries) {
      const file = entries.some(isAbandoned) ? await fileOf(git, folder) : null;
      const ids = new Set(file ? readIds(file) : []);
      return entries.map((entry) => (isAbandoned(entry) && ids.has(entry.id) ? { ...entry, reason: 'cancelled' } : entry));
    },
    async drop(folder, entries, id) {
      const file = entries.some((entry) => entry.id === id && isAbandoned(entry)) ? await fileOf(git, folder) : null;
      if (!file) return false;
      write(file, [...readIds(file).filter((one) => one !== id), id]);
      return true;
    },
    async restore(folder, id) {
      const file = await fileOf(git, folder);
      const ids = file ? readIds(file) : [];
      if (file && ids.includes(id))
        write(
          file,
          ids.filter((one) => one !== id),
        );
    },
  };
}
