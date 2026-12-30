// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import path from 'path';

function getFolderIndexMtimeMs(folderPath: string): number {
  let indexMtimeMs: number;

  try {
    indexMtimeMs = fs.statSync(folderPath).mtimeMs;
  } catch {
    return 0;
  }

  try {
    // Session files are appended in place, which updates the file mtime but
    // often leaves the containing directory mtime unchanged.
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      try {
        const fileMtimeMs = fs.statSync(path.join(folderPath, entry.name)).mtimeMs;
        if (fileMtimeMs > indexMtimeMs) indexMtimeMs = fileMtimeMs;
      } catch {
        // Gone since the folder was read.
      }
    }
  } catch {
    // A folder that cannot be listed keeps its own mtime.
  }

  return indexMtimeMs;
}

/**
 * Did a transcript grow past the bytes its cached row covers? Its mtime alone misses an append that lands in the clock
 * tick of the last read, and a Claude read stops at the size it found first. A row without a byte offset (0, or
 * another CLI's) cannot tell, and is left to its mtime.
 */
function transcriptGrewPast(indexedBytes: number | null | undefined, size: number): boolean {
  return typeof indexedBytes === 'number' && indexedBytes > 0 && size > indexedBytes;
}

export { getFolderIndexMtimeMs, transcriptGrewPast };
