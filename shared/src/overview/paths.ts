// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// paths.ts — the paths a widget names: which folder of the project a file is in, and how a file or a folder is called.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** A path from the start of a disk, of this computer or of Windows. */
const isWhole = (path: string): boolean => /^([\\/]|[A-Za-z]:)/.test(path);

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character at the start, with nothing repeated
const isInside = (root: string, path: string): boolean => path.startsWith(root) && /^[\\/]/.test(path.slice(root.length));

/**
 * The folder a file is in, of the project's own and the attached ones, and its path from there. `path` is whole, or from the
 * project's folder: then there is no `root`. Null for one in none of them.
 */
function placeOfFile(folders: readonly string[], path: string): { root: string | undefined; path: string } | null {
  // The innermost: a folder can be inside another.
  const root = folders
    .filter((folder) => isInside(folder, path))
    .sort((a, b) => b.length - a.length)
    .at(0);
  if (root) return { root, path: path.slice(root.length + 1) };
  return isWhole(path) ? null : { root, path };
}

/** The last part of a path, of this computer or of Windows. */
const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export { baseName, placeOfFile };
