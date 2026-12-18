// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-folder.ts: what a judge's folder holds that the permission rules of OpenCode cannot cover by themselves, found
// before the run. Verified with OpenCode 2.4.3:
//   - `read` follows a symbolic link in the folder that points outside it (Claude Code's Read does not), so each such link
//     gets a deny rule of its own (opencode-args.ts);
//   - `grep` has no path to match a rule against (its resource is the search pattern), so it can print a secret file such as
//     `.env`, unless git ignores it: with a secret-like file in the folder, `grep` is left off.
// The folders `.git` and `node_modules` are not entered: a checkout holds no link of its own there, and the second is made by
// the package manager.

import fs from 'node:fs';
import path from 'node:path';

interface FolderScan {
  /** Links in the folder that point outside it and outside the folders the judge was given, as paths relative to the folder (with `/`). */
  links: string[];
  /** Files whose names look like secrets (an env file, a key, a token file). */
  secrets: string[];
  /** The folder has more entries than the scan reads: what it did not read is not known. */
  tooBig: boolean;
}

/** The part of a directory entry the scan reads. */
interface Entry {
  name: string;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

interface ScanIo {
  readdir(dir: string): Entry[];
  /** The real path, or null (a link that points nowhere). */
  realpath(file: string): string | null;
}

const SKIPPED = new Set(['.git', 'node_modules']);
const MAX_ENTRIES = 200_000;
const SECRET_NAMES = [/\.(pem|p12|pfx)$/, /^id_(rsa|dsa|ecdsa|ed25519)(\.|$)/, /^\.(npmrc|netrc|pypirc|git-credentials)$/, /^credentials\.json$/];
const NOT_SECRET = /\.(example|sample|template|dist)$/;

const REAL_IO: ScanIo = {
  readdir: (dir) => fs.readdirSync(dir, { withFileTypes: true }),
  realpath(file) {
    try {
      return fs.realpathSync(file);
    } catch {
      return null;
    }
  },
};

/** True for the name of a file that is likely to hold a secret (a template such as `.env.example` is not one). */
const isEnvName = (name: string): boolean => name === '.env' || name.startsWith('.env.') || name.endsWith('.env');
const isSecretName = (name: string): boolean => (isEnvName(name) || SECRET_NAMES.some((pattern) => pattern.test(name))) && !NOT_SECRET.test(name);

const inside = (file: string, folder: string): boolean => file === folder || file.startsWith(folder + path.sep);

/** The entries of a folder; one that cannot be listed holds nothing the judge can read either. */
function listing(io: ScanIo, dir: string): Entry[] {
  try {
    return io.readdir(dir);
  } catch {
    return [];
  }
}

/** Walks the folder: its links that leave it, and its secret-like files. Never throws: a folder that cannot be read counts as empty. */
function scanFolder(cwd: string, allowed: string[], io: ScanIo = REAL_IO): FolderScan {
  const root = io.realpath(cwd) ?? cwd;
  const open = [root, ...allowed.map((dir) => io.realpath(dir) ?? dir)];
  const scan: FolderScan = { links: [], secrets: [], tooBig: false };
  const queue: string[] = [''];
  let seen = 0;

  const visit = (at: string, entry: Entry): void => {
    const relative = at === '' ? entry.name : `${at}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      const target = io.realpath(path.join(cwd, relative));
      if (target !== null && !open.some((folder) => inside(target, folder))) scan.links.push(relative);
    } else if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) queue.push(relative);
    } else if (isSecretName(entry.name)) scan.secrets.push(relative);
  };

  for (let at = queue.shift(); at !== undefined && !scan.tooBig; at = queue.shift()) {
    const entries = listing(io, path.join(cwd, at));
    seen += entries.length;
    entries.forEach((entry) => visit(at, entry));
    scan.tooBig = seen > MAX_ENTRIES;
  }
  return scan;
}

export { isSecretName, scanFolder };
export type { FolderScan, ScanIo };
