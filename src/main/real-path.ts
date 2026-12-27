// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a folder really is, and whether it is inside another: how a session is
// placed in a project (projects.ts, activity/ownership.ts).
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';

// realpath of the longest existing ancestor, with the rest joined back on.
// A session cwd may be a directory that no longer exists (a removed worktree),
// and on macOS /var is a symlink to /private/var, so comparing a resolved
// path against a realpath'd root would miss.
export function realOrResolved(p: string): string {
  const resolved = path.resolve(p);
  let current = resolved;
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...tail);
    } catch {
      /* not there: its parent may be */
    }
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    tail.unshift(path.basename(current));
    current = parent;
  }
}

/** realpathSync without stopping the app. fs.promises.realpath can write the same place in another way, such as a drive of Windows by its server. */
export const realpathAsync = (p: string): Promise<string> => promisify(fs.realpath)(p);

/** realOrResolved without stopping the app: for a folder on a disk that may not answer. */
export async function realOrResolvedAsync(p: string): Promise<string> {
  const resolved = path.resolve(p);
  const from = async (current: string, tail: readonly string[]): Promise<string> => {
    const real = await realpathAsync(current).catch(() => null);
    if (real !== null) return path.join(real, ...tail);
    const parent = path.dirname(current);
    return parent === current ? resolved : from(parent, [path.basename(current), ...tail]);
  };
  return from(resolved, []);
}

export function isInside(child: string, parent: string): boolean {
  if (child === parent) return true;
  return child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}
