// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a Claude CLI asks the IDE to show (mcp-bridge.ts): openFile and
// openDiff name a path, and Axiboard reads it on the main thread. Only a
// regular file of the size the viewer takes is read: a FIFO or a device waits
// for a writer or never ends, and a huge file takes the app's time and memory.

import fs from 'fs';
import { MAX_PREVIEW_BYTES } from './project-files';

/** The text of the file, or why it will not be shown. Throws what the system says when the file cannot be opened. */
function readRegular(filePath: string): { content: string } | { refused: string } {
  // Opening a FIFO waits for a writer, unless it is opened without blocking.
  const fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return { refused: `${filePath} is not a regular file` };
    if (stat.size > MAX_PREVIEW_BYTES) return { refused: `${filePath} is too large to show: over ${MAX_PREVIEW_BYTES / (1024 * 1024)} MB` };
    return { content: fs.readFileSync(fd, 'utf8') };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The text of a file the CLI named, for a call that shows it. A file that cannot be opened (it is not there, no
 * permission) is taken as empty, as a new file is, and `unreadable` hears why. One that is not a regular file, or is
 * too big, is refused: `refuse` hears why, to tell the CLI, and the answer is null.
 */
export function readForIde(filePath: string, unreadable: (err: Error) => void, refuse: (message: string) => void): string | null {
  let read: ReturnType<typeof readRegular> = { content: '' };
  try {
    read = readRegular(filePath);
  } catch (err) {
    unreadable(err as Error);
  }
  if ('refused' in read) {
    refuse(read.refused);
    return null;
  }
  return read.content;
}
