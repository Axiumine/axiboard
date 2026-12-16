// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Paths of the computer, as it writes them: /home/demo/app on macOS and Linux,
// C:\work\app on Windows. Inside a folder a path has / on every one (the
// computer sees to it: remote-checks.ts in axiboard), and Git's always do.

/** Whether a full path is a Windows one. */
export const isWindowsPath = (path: string): boolean => /^[A-Za-z]:[\\/]/.test(path);

/** Whether a path the user wrote is a full one, for the computer that has `like` (another of its paths). */
export function isFullPath(path: string, like?: string): boolean {
  if (like !== undefined) return isWindowsPath(like) ? isWindowsPath(path) : path.startsWith('/');
  return path.startsWith('/') || isWindowsPath(path);
}

const parts = (path: string): string[] => path.split(isWindowsPath(path) ? /[\\/]/ : '/').filter(Boolean);

/** The last part of a path, for titles: the drive itself for C:\, / for the root. */
export function baseName(path: string): string {
  const all = parts(path);
  if (isWindowsPath(path) && all.length === 1) return `${all[0]}\\`;
  return all.pop() ?? path;
}

/** The folder a full path is in; the top of the drive or / when there is nothing over it. */
export function parentOf(path: string): string {
  const windows = isWindowsPath(path);
  const all = parts(path).slice(0, -1);
  if (!windows) return `/${all.join('/')}`;
  return all.length > 1 ? all.join('\\') : `${all[0] ?? path.slice(0, 2)}\\`;
}

/** `inside` (with /) under the folder `root`, written as the computer does. */
export function joinPath(root: string, inside: string): string {
  if (!inside) return root;
  return isWindowsPath(root) ? `${root.replace(/[\\/]+$/, '')}\\${inside.replace(/\//g, '\\')}` : `${root.replace(/\/$/, '')}/${inside}`;
}
