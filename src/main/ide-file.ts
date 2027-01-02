// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a Claude CLI asks the IDE to show (mcp-bridge.ts): openFile and
// openDiff name a path, and Axiboard reads it. Only a regular file that is not
// huge is read: a FIFO or a device waits for a writer or never ends, and a file
// of hundreds of MB takes the app's memory. The limit is far above the 2 MB of
// the viewers (project-files.ts): a CLI asks for the diff of any text file it
// edited, and a log or a bundle of several MB is one. The read is asynchronous,
// so a file on a drive that does not answer waits on a thread of the pool and
// not on the main one.

import fs from 'fs';
import path from 'path';
import { narrowed } from '../common/narrow';
import { isDocumentType } from './documents/file-types';
import { previewType, readPreviewFile } from './project-files';
import type { PreviewFileResult } from './project-files';

const MAX_IDE_FILE_BYTES = 32 * 1024 * 1024;

/** The text of the file, or why it will not be shown. Rejects with what the system says when the file cannot be opened. */
async function readRegular(filePath: string): Promise<{ content: string } | { refused: string }> {
  // Opening a FIFO waits for a writer, unless it is opened without blocking.
  const file = await fs.promises.open(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) return { refused: `${filePath} is not a regular file` };
    if (stat.size > MAX_IDE_FILE_BYTES) return { refused: `${filePath} is too large to show: over ${MAX_IDE_FILE_BYTES / (1024 * 1024)} MB` };
    return { content: await file.readFile('utf8') };
  } finally {
    await file.close();
  }
}

/**
 * The text of a file the CLI named, for a call that shows it. A file that cannot be opened (it is not there, no
 * permission) is taken as empty, as a new file is, and `unreadable` hears why. One that is not a regular file, or is
 * too big, is refused: `refuse` hears why, to tell the CLI, and the answer is null.
 */
export async function readForIde(filePath: string | undefined, unreadable: (err: unknown) => void, refuse: (message: string) => void): Promise<string | null> {
  let read: Awaited<ReturnType<typeof readRegular>> = { content: '' };
  try {
    read = await readRegular(narrowed(filePath, (value): value is string => typeof value === 'string', 'the path of a file'));
  } catch (err) {
    unreadable(err);
  }
  if ('refused' in read) {
    refuse(read.refused);
    return null;
  }
  return read.content;
}

/** A document the CLI named, as its preview takes it; null for a file that is not one, or cannot be read. */
export function readDocumentForIde(filePath: unknown): PreviewFileResult | null {
  if (typeof filePath !== 'string' || !isDocumentType(previewType(filePath))) return null;
  try {
    return readPreviewFile(filePath, path.dirname(filePath));
  } catch {
    return null;
  }
}
