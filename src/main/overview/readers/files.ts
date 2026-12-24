// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of the project itself: the ones that came last, the ones the user added or pinned, and how its brief and its
// memory begin. No event says that a file changed: the apps ask for these every minute while they are on screen
// (sources.ts).
import fs from 'node:fs';
import path from 'node:path';
import { briefLines } from '../../../../shared/src/overview/brief-text';
import { memoryEntries } from '../../../../shared/src/overview/memory-text';
import { placeOfFile } from '../../../../shared/src/overview/paths';
import type { AddedSource, BriefSource, MemoryFileSource, PinnedFile, PinnedSource, RecentSource } from '../../../../shared/src/overview/sources-files';
import { mapLimit } from '../../disk-usage';
import type { DescribedOpenedFiles } from '../../opened-files';
import { ADDED_FILES_DIR } from '../../project-layout';
import { recentFilesIn } from '../../recent-files';
import { hasEntry, look } from '../folder-look';
import { SourceError, type SourceReader } from '../reading';

/** More than the tallest card has room for. */
const MOST_ROWS = 30;
const FILES_AT_ONCE = 16;

/** What `work` finds in the project's folder; it throws when the folder cannot be opened, or does not answer. */
async function inFolder<T>(root: string, work: () => Promise<T>): Promise<T> {
  const looked = await look(root, work);
  if ('unread' in looked) throw new SourceError(looked.unread);
  return looked.found;
}

export const recentReader: SourceReader<RecentSource, 'now'> = {
  kind: 'now',
  events: [],
  async read({ root }) {
    // One more than is told: it says that there are more.
    const { files, isPart } = await inFolder(root, () => recentFilesIn(root, MOST_ROWS + 1));
    return {
      value: {
        isPart, files: files.slice(0, MOST_ROWS).map(({ relativePath, addedMs }) => ({ path: relativePath, at: addedMs })),
        ...(files.length > MOST_ROWS && { hasMore: true as const }),
      },
    };
  },
};

/** The files of a folder, by when each was written there: a copy keeps the time the first one was made. */
async function filesIn(root: string, dir: string): Promise<AddedSource['files']> {
  const entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && !entry.name.startsWith('.')).map(({ name }) => path.join(dir, name));
  const looked = await mapLimit(files, FILES_AT_ONCE, async file => ({ path: file, at: (await fs.promises.lstat(path.join(root, file)).catch(() => null))?.mtimeMs }));
  return looked.flatMap(({ path: file, at }) => (at === undefined ? [] : { path: file, at }));
}

export const addedReader: SourceReader<AddedSource, 'now'> = {
  kind: 'now',
  events: ['projects-changed'],
  async read({ root }) {
    const isThere = await inFolder(root, () => hasEntry(root, ADDED_FILES_DIR));
    const files = isThere ? await inFolder(path.join(root, ADDED_FILES_DIR), () => filesIn(root, ADDED_FILES_DIR)) : [];
    files.sort((a, b) => b.at - a.at);
    return { value: { files: files.slice(0, MOST_ROWS), total: files.length } };
  },
};

/** The pins are of the whole app: said after each change of them (main.ts). */
export const PINNED_CHANGED = 'pinned-files-changed';

export interface PinnedDeps {
  /** The pinned files, by their whole paths, in the order the user gave them. */
  pinned: () => readonly string[];
  /** What is known of them now, each looked for off the main thread (opened-files.ts). */
  describe: (files: readonly string[]) => Promise<Pick<DescribedOpenedFiles, 'pinned'>>;
}

export function pinnedReader({ pinned, describe }: PinnedDeps): SourceReader<PinnedSource, 'now'> {
  return {
    kind: 'now',
    // The second is said when the disk of a file answers again (file-lookup.ts).
    events: [PINNED_CHANGED, 'opened-files-changed'],
    async read({ root, folders }) {
      const placed = new Map(pinned().flatMap((file) => {
        const place = placeOfFile([root, ...folders], file);
        if (!place?.root) return [];
        const above = place.root === root ? [] : [path.basename(place.root)];
        return [[file, path.join(...above, path.dirname(place.path))]];
      }));
      const { pinned: found } = await describe([...placed.keys()]);
      return {
        value: {
          files: found.filter(({ exists, unreachable }) => exists || unreachable).map(({ filePath, unreachable }): PinnedFile => {
            const folder = placed.get(filePath) ?? '';
            return { path: filePath, folder: folder === '.' ? '' : folder, ...(unreachable && { isAway: true }) };
          }),
        },
      };
    },
  };
}

// --- The memory and the brief ---

/** A file no larger than this is read whole. */
const WHOLE_BYTES = 512 * 1024;
/** What is read of a larger one at each of its ends: what is new is at one of them. */
const END_BYTES = 128 * 1024;

async function readAt(handle: fs.promises.FileHandle, position: number, length: number): Promise<string> {
  const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(length), position });
  return buffer.toString('utf8', 0, bytesRead);
}

/** A text file, or its two ends when it is large: whole lines, and from the first heading on at the end. */
async function readText(file: string): Promise<{ text: string; isWhole: boolean }> {
  const handle = await fs.promises.open(file);
  try {
    const { size } = await handle.stat();
    if (size <= WHOLE_BYTES) return { text: await readAt(handle, 0, size), isWhole: true };
    const start = await readAt(handle, 0, END_BYTES);
    const end = await readAt(handle, size - END_BYTES, END_BYTES);
    return { text: `${start.slice(0, start.lastIndexOf('\n') + 1)}\n${end.slice(Math.max(end.search(/\n#/), end.indexOf('\n')) + 1)}`, isWhole: false };
  } finally {
    await handle.close();
  }
}

/**
 * What `make` gives of a text file in the project's folder, `none` when there is no such file. It is kept with the size and
 * the time of the file, and the file is opened again only when one of them is another.
 */
function keptOf<T>(name: string, none: T, make: (text: string, isWhole: boolean) => T): (root: string) => Promise<T> {
  const kept = new Map<string, { stamp: string; made: T }>();
  async function readNow(file: string): Promise<T> {
    const stat = await fs.promises.stat(file);
    // Not opened: a pipe would never end.
    if (!stat.isFile()) throw new SourceError(`${name} is not a file.`);
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    const before = kept.get(file);
    if (before?.stamp === stamp) return before.made;
    const { text, isWhole } = await readText(file);
    const made = make(text, isWhole);
    kept.set(file, { stamp, made });
    return made;
  }
  return root => inFolder(root, async () => {
    if (!await hasEntry(root, name)) return none;
    try {
      return await readNow(path.join(root, name));
    } catch (error) {
      throw error instanceof SourceError ? error : new SourceError(`${name} cannot be read.`);
    }
  });
}

const MOST_ENTRIES = 12;
const linesIn = (text: string): number => (text ? text.replace(/\n$/, '').split('\n').length : 0);

const memoryOf = keptOf<MemoryFileSource>('memory.md', { entries: [], lines: 0 }, (text, isWhole) => ({
  entries: memoryEntries(text, MOST_ENTRIES), lines: isWhole ? linesIn(text) : null,
}));

export const memoryFileReader: SourceReader<MemoryFileSource, 'now'> = {
  kind: 'now',
  events: [],
  read: async ({ root }) => ({ value: await memoryOf(root) }),
};

const briefOf = keptOf<BriefSource>('CLAUDE.md', { lines: [] }, text => ({ lines: briefLines(text) }));

export const briefReader: SourceReader<BriefSource, 'now'> = {
  kind: 'now',
  // The app writes the block it keeps in it when the project's name or folders change.
  events: ['projects-changed'],
  read: async ({ root }) => ({ value: await briefOf(root) }),
};
