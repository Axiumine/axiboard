// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the diffs of a project, in <data>/server/diff-comments.json, under the keys and in the form the desktop
// keeps them in its window. The file is read again at each change, so that two windows write over nothing of each other.
//
//   const { store, all } = useComments(projectId);     `all` has the one being written too
//
import { CommentsStore, goneComments, type CommentsStorage, type KeptComment } from '@axiboard/shared/diff-comment-store';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import fs from 'node:fs';
import path from 'node:path';
import { useEffect, useSyncExternalStore } from 'react';
import { useHost } from '../../ui/host';
import { useShell } from '../../ui/hooks';

export interface CommentsDisk extends CommentsStorage {
  /** Every key that holds something. */
  readonly keys: () => string[];
}

const isMissing = (error: unknown): boolean => isRecord(error) && error['code'] === 'ENOENT';

/** What the file holds. None where there is no file or it is broken; a file that cannot be read throws, and stays. */
function readFile(file: string): Readonly<Record<string, unknown>> {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (isMissing(error)) return {};
    throw error;
  }
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) && !isList(value) ? value : {};
  } catch {
    return {};
  }
}

/** In one step, and for its owner alone: it holds lines of code and what was written of them. */
function writeFile(file: string, record: Readonly<Record<string, unknown>>): void {
  const temp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function diskStorage(file: string): CommentsDisk {
  return {
    getItem: (key) => {
      const value = readFile(file)[key];
      return value === undefined ? null : JSON.stringify(value);
    },
    setItem: (key, text) => {
      const value: unknown = JSON.parse(text);
      writeFile(file, { ...readFile(file), [key]: value });
    },
    removeItem: (key) => writeFile(file, Object.fromEntries(Object.entries(readFile(file)).filter(([name]) => name !== key))),
    keys: () => Object.keys(readFile(file)),
  };
}

/** With no data folder, as in a test, they are kept in memory alone. */
export function memoryStorage(): CommentsDisk {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => {
      kept.set(key, value);
    },
    removeItem: (key) => {
      kept.delete(key);
    },
    keys: () => [...kept.keys()],
  };
}

interface Opened {
  readonly store: CommentsStore;
  readonly disk: CommentsDisk;
}

const opened = new Map<string, Opened>();

/** One store for all the views of a project. */
export function storeOf(dataDir: string, projectId: string): Opened {
  const name = `${dataDir}\n${projectId}`;
  let found = opened.get(name);
  if (!found) {
    const disk = dataDir ? diskStorage(path.join(dataDir, 'server', 'diff-comments.json')) : memoryStorage();
    found = { store: new CommentsStore(projectId, disk), disk };
    opened.set(name, found);
  }
  return found;
}

export interface Comments {
  readonly store: CommentsStore;
  /** Those that are kept, which are counted and listed. */
  readonly kept: readonly KeptComment[];
  /** Those, and the one being written that is not among them yet. */
  readonly all: readonly KeptComment[];
  readonly loose: KeptComment | null;
  /** What keeps them from being saved; '' for nothing. */
  readonly problem: string;
}

/** `id`: the project's, as the views name it. */
export function useComments(id: string): Comments {
  const { dataDir } = useHost();
  const { store } = storeOf(dataDir, splitVcsId(id).projectId);
  const kept = useSyncExternalStore(store.subscribe, store.list);
  const loose = useSyncExternalStore(store.subscribe, store.loose);
  const problem = useSyncExternalStore(store.subscribe, store.problem);
  return { store, kept, all: loose ? [...kept, loose] : kept, loose, problem };
}

/** Reads, as a view opens, what another window wrote meanwhile. */
export function useReread(store: CommentsStore): void {
  useEffect(() => store.onStorage(null), [store]);
}

/** The data folders whose comments of gone projects were taken away already: once each is enough. */
const tidied = new Set<string>();

/** Takes away the comments of the projects that are no more, as the desktop does when the Changes open. */
export function useTidyComments(id: string): void {
  const { link } = useShell();
  const { dataDir } = useHost();
  const { projectId } = splitVcsId(id);
  useEffect(() => {
    if (tidied.has(dataDir)) return;
    const { disk } = storeOf(dataDir, projectId);
    const projects = async (): Promise<readonly { id: string }[]> => (await link.request('get-project-tree', false)).projects;
    const tidy = async (): Promise<void> => {
      const gone = await goneComments(disk.keys(), projectId, projects);
      if (!gone) return;
      tidied.add(dataDir);
      for (const key of gone) disk.removeItem(key);
    };
    // A file that cannot be read or written is left as it is.
    tidy().catch(() => undefined);
  }, [link, dataDir, projectId]);
}
