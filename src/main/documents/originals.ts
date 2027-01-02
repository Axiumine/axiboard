// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The copies of documents as they were before Axiboard first wrote over them, in the data folder. One per file, the oldest
// dropped past the limits, and those of a project's folders gone with the project.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FOLDER = 'document-originals';
/** The file that says which document a kept copy is of. */
const OF = 'path.txt';
export const ORIGINAL_LIMITS = { files: 100, bytes: 500 * 1024 * 1024 };

const rootOf = (dataDir: string): string => path.join(dataDir, FOLDER);
const folderOf = (dataDir: string, filePath: string): string => path.join(rootOf(dataDir), createHash('sha256').update(filePath).digest('hex').slice(0, 32));

interface Kept {
  folder: string;
  of: string;
  bytes: number;
  at: number;
}

function read(folder: string): Kept | null {
  try {
    const of = fs.readFileSync(path.join(folder, OF), 'utf8');
    const stat = fs.statSync(path.join(folder, path.basename(of)));
    return { folder, of, bytes: stat.size, at: stat.mtimeMs };
  } catch {
    return null;
  }
}

function all(dataDir: string): Kept[] {
  try {
    const root = rootOf(dataDir);
    return fs.readdirSync(root).flatMap((name) => read(path.join(root, name)) ?? []);
  } catch {
    return [];
  }
}

const remove = (folder: string): void => fs.rmSync(folder, { recursive: true, force: true });

/** Drop the oldest copies past the limits; `keep` stays. */
function trim(dataDir: string, keep: string, limits: typeof ORIGINAL_LIMITS): void {
  let files = 0;
  let bytes = 0;
  for (const kept of all(dataDir).sort((a, b) => Number(b.folder === keep) - Number(a.folder === keep) || b.at - a.at)) {
    files += 1;
    bytes += kept.bytes;
    if (kept.folder !== keep && (files > limits.files || bytes > limits.bytes)) remove(kept.folder);
  }
}

/** Keep `current`, what `filePath` holds, unless a copy of that file is already kept. Throws when it cannot be kept. */
export function keepOriginal(dataDir: string, filePath: string, current: Uint8Array, limits = ORIGINAL_LIMITS): void {
  const folder = folderOf(dataDir, filePath);
  if (read(folder)?.of === filePath) return;
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, path.basename(filePath)), current, { mode: 0o600 });
  // Written last: a copy cut by a full disk is not taken for one.
  fs.writeFileSync(path.join(folder, OF), filePath, { mode: 0o600 });
  trim(dataDir, folder, limits);
}

const within = (folder: string, file: string): boolean => {
  const relative = path.relative(folder, file);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

export function forgetOriginals(dataDir: string, folders: readonly string[]): void {
  for (const kept of all(dataDir)) if (folders.some((folder) => within(folder, kept.of))) remove(kept.folder);
}
