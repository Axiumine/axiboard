// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session started in a linked git worktree works on its own copy of the files. Handing it the other checkouts of
// the same repository as extra directories would let it read and edit the wrong copy, and load its instructions
// twice. Read from the .git entries alone, so that it can be asked while a launch is being put together.
import fs from 'fs';
import path from 'path';
import { realOrResolved } from './real-path';

export interface Checkout {
  /** The folder that holds the .git entry. */
  top: string;
  /** The git directory every checkout of the repository shares. */
  common: string;
  /** Whether it is a linked worktree, not the repository's main checkout. */
  linked: boolean;
}

const textOf = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
};

/** The checkout whose .git entry is in `dir`, or null. */
function checkoutAt(dir: string): Checkout | null {
  const meta = path.join(dir, '.git');
  let stat: fs.Stats;
  try {
    stat = fs.statSync(meta);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return { top: dir, common: realOrResolved(meta), linked: false };
  const text = textOf(meta);
  const pointer = text.startsWith('gitdir:') ? text.slice('gitdir:'.length).trim() : '';
  if (!pointer) return null;
  const admin = path.resolve(dir, pointer);
  // A linked worktree's git directory names the shared one; a submodule's has no such file.
  const shared = textOf(path.join(admin, 'commondir'));
  return { top: dir, common: realOrResolved(shared ? path.resolve(admin, shared) : admin), linked: !!shared };
}

/** The checkout `dir` is in. */
export function checkoutOf(dir: string): Checkout | null {
  const found = checkoutAt(dir);
  if (found) return found;
  const parent = path.dirname(dir);
  return parent === dir ? null : checkoutOf(parent);
}

/** `folders` without the other checkouts of the repository that `cwd`, when it is in a linked worktree, is one of. */
export function withoutOtherCheckouts(cwd: string, folders: string[]): string[] {
  const own = checkoutOf(cwd);
  if (!own?.linked) return folders;
  return folders.filter((folder) => {
    const other = checkoutAt(realOrResolved(folder));
    return !other || other.common !== own.common || other.top === own.top;
  });
}
