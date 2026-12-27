// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The .env files a new worktree of a project is given (projects.ts).
//
// git worktree add checks out tracked files only, so a repository's .env stays
// behind in the source checkout and the new worktree cannot run the app. The
// new project dialog lists what it found and the user picks; nothing is copied
// unless a name was asked for.

import fs from 'fs';
import path from 'path';
import { listEnvFiles } from './env-files';
import { codeOf, isList } from '../common/unknown-values';
import { state } from './projects-state';

/** A sample file is listed but never picked by default: it is usually tracked already. */
function isEnvSample(name: string): boolean {
  return /^\.env\.(example|sample|template|dist)$/i.test(path.basename(name));
}

/** The names the dialog ticks for the user: everything but the samples. */
export function defaultEnvSelection(dir: unknown): string[] {
  return listEnvFiles(dir).filter((name) => !isEnvSample(name));
}

/** Create the missing parents of `name` in `target`, never copying through a destination symlink: throws on one. */
function makeEnvParents(target: string, name: string): void {
  let parent = target;
  for (const part of name.split(path.sep).slice(0, -1)) {
    parent = path.join(parent, part);
    try {
      fs.mkdirSync(parent);
    } catch (err) {
      if (codeOf(err) !== 'EEXIST') throw err;
    }
    if (!fs.lstatSync(parent).isDirectory()) throw new Error('Unsafe destination directory'); // a symlink is not one
  }
}

/** Whether one file was copied. */
function copyEnvFile(source: string, target: string, name: string): boolean {
  const dest = path.join(target, name);
  if (fs.existsSync(dest)) return false;
  try {
    makeEnvParents(target, name);
    fs.copyFileSync(path.join(source, name), dest, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(dest, fs.statSync(path.join(source, name)).mode & 0o777);
    return true;
  } catch (err) {
    state.log.error?.(`[projects] could not copy ${name} into ${target}`, err);
    return false;
  }
}

/**
 * Copy the named .env files from one folder to another. A name the source
 * does not actually have is ignored, so the renderer can never name a path of
 * its own, and an existing destination is never overwritten.
 */
export function copyEnvFiles(source: string, target: string, names: unknown): { copied: string[]; skipped: unknown[] } {
  const wanted = isList(names) ? names : [];
  const copied: string[] = [];
  const skipped: unknown[] = [];
  if (!wanted.length) return { copied, skipped };
  const available = new Set<string>(listEnvFiles(source));
  const isAvailable = (name: unknown): name is string => typeof name === 'string' && available.has(name);
  for (const name of wanted) {
    if (isAvailable(name) && copyEnvFile(source, target, name)) copied.push(name);
    else skipped.push(name);
  }
  return { copied, skipped };
}
