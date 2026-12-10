// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finding a command-line program the app runs itself (cloudflared, ngrok, gh).
// An app opened from the Finder gets a short PATH without Homebrew's folders,
// so those are searched too, after PATH.

import fs from 'fs';
import path from 'path';

const HOMEBREW_BINS: string[] = ['/opt/homebrew/bin', '/usr/local/bin'];

interface FindBinaryOptions {
  pathEnv?: string;
  exists?: (candidate: string) => boolean;
}

/** Where a program is: PATH first, then Homebrew's folders (an app opened from the Finder has a short PATH). */
function findBinary(name: string, { pathEnv = process.env.PATH || '', exists = fs.existsSync }: FindBinaryOptions = {}): string | null {
  for (const dir of [...pathEnv.split(path.delimiter).filter(Boolean), ...HOMEBREW_BINS]) {
    const candidate = path.join(dir, name);
    if (exists(candidate)) return candidate;
  }
  return null;
}

/** PATH with Homebrew's folders added at the end when they are missing. */
function pathWithHomebrew(pathEnv: string = process.env.PATH || ''): string {
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of HOMEBREW_BINS) if (!dirs.includes(dir)) dirs.push(dir);
  return dirs.join(path.delimiter);
}

export { findBinary, pathWithHomebrew, HOMEBREW_BINS };
