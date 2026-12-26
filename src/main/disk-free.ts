// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room left on the disk of a folder.
import fs from 'node:fs';

/** How many bytes the disk of a folder has left for this user. */
export function freeBytesOf(dir: string): number {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize;
}
