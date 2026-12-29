// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Paths of the computer, as it writes them: /home/demo/app on macOS and Linux, C:\work\app on Windows.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** Whether a full path is a Windows one. */
const isWindowsPath = (path: string): boolean => /^[A-Za-z]:[\\/]/.test(path);

/** A backslash parts a Windows path alone: elsewhere it is a letter of a name. */
const pathParts = (path: string): string[] => path.split(isWindowsPath(path) ? /[\\/]/ : '/').filter(Boolean);

/** The last part of a path, for titles: the drive itself for C:\, / for the root. */
function baseName(path: string): string {
  const all = pathParts(path);
  if (isWindowsPath(path) && all.length === 1) return `${all.join('')}\\`;
  return all.pop() ?? path;
}

export { baseName, isWindowsPath, pathParts };
