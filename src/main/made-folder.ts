// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';

/** Whether nothing is at `at`: not even a link, so a link that leads nowhere counts as there. Any other error says nothing about it. */
function isMissing(at: string): boolean {
  try {
    fs.lstatSync(at);
    return false;
  } catch (err) {
    return codeOf(err) === 'ENOENT';
  }
}

/**
 * The first folder on the way to `dir` that is not there yet, which is what making `dir` creates; null when `dir` is there.
 * The top of the way (a drive or a share that is not there) is not made by a mkdir: it is left to give its own error.
 */
function firstMissing(dir: string): string | null {
  let missing: string | null = null;
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (path.dirname(at) === at || !isMissing(at)) return missing;
    missing = at;
  }
}

function removeMade(made: string, onError: (err: unknown) => void): void {
  try {
    fs.rmSync(made, { recursive: true, force: true });
  } catch (err) {
    onError(err);
  }
}

/**
 * Make `dir` (and the folders above it that are missing) and run `fill` in it.
 * When either fails, what this call made is removed and nothing else: a folder
 * that was there before is never touched, nor what is in it. The first error is
 * the one thrown; one met while removing goes to `onError`.
 */
export function makeFolder(dir: string, fill: () => void, onError: (err: unknown) => void): void {
  const made = firstMissing(dir);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fill();
  } catch (err) {
    if (made) removeMade(made, onError);
    throw err;
  }
}
