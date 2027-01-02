// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What names a repository on this computer, so that a note of it follows its folder into every project: the address of
// its remote without the credentials, else the path of its main checkout. Kept on this computer only. Read from the
// files of git, with no process: a session's start waits for it.

import fs from 'node:fs';
import path from 'node:path';

function read(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The value of the first line that starts with `name` and `separator`, trimmed. */
function valueOf(lines: readonly string[], name: string, separator: string): string | null {
  for (const line of lines) {
    const at = line.indexOf(separator);
    if (at > 0 && line.slice(0, at).trim() === name) return line.slice(at + 1).trim();
  }
  return null;
}

/** The git folder of the checkout, the one that the checkouts of a repository share, and the folder of the checkout; null outside git. */
function gitFoldersOf(folder: string): { own: string; common: string; top: string } | null {
  for (let dir = path.resolve(folder); ; dir = path.dirname(dir)) {
    const dot = path.join(dir, '.git');
    if (fs.existsSync(dot)) {
      // A worktree and a submodule have a file that names their git folder.
      const named = valueOf((read(dot) ?? '').split('\n'), 'gitdir', ':');
      const own = named === null ? dot : path.resolve(dir, named);
      const shared = read(path.join(own, 'commondir'));
      return { own, common: shared === null ? own : path.resolve(own, shared.trim()), top: dir };
    }
    if (path.dirname(dir) === dir) return null;
  }
}

export function isGitFolder(folder: string): boolean {
  return gitFoldersOf(folder) !== null;
}

export interface WorkingCopy {
  root: string;
  /** The first checkout of the repository, and no worktree of it. */
  isMain: boolean;
  /** '' outside git, or on no branch. */
  branch: string;
}

const HEAD_BRANCH = 'ref: refs/heads/';

/** The working copy a folder is in; outside git, the folder itself. */
export function workingCopyOf(folder: string): WorkingCopy {
  const found = gitFoldersOf(folder);
  if (!found) return { root: path.resolve(folder), isMain: true, branch: '' };
  const head = read(path.join(found.own, 'HEAD')) ?? '';
  return { root: found.top, isMain: found.own === found.common, branch: head.startsWith(HEAD_BRANCH) ? head.slice(HEAD_BRANCH.length).trim() : '' };
}

/** The host and the path of an address: a URL, or `user@host:path`; null for a path of this computer. */
function partsOf(address: string): { host: string; rest: string } | null {
  if (address.includes('://')) {
    const url = URL.parse(address);
    return url ? { host: url.host, rest: url.pathname } : null;
  }
  const colon = address.indexOf(':');
  const slash = address.indexOf('/');
  // A drive letter is one character before the colon.
  if (colon < 2 || (slash !== -1 && slash < colon)) return null;
  return { host: address.slice(address.indexOf('@') + 1, colon), rest: address.slice(colon + 1) };
}

function withoutEnds(value: string): string {
  let start = 0;
  let end = value.length;
  while (value[start] === '/') start += 1;
  while (end > start && value[end - 1] === '/') end -= 1;
  return value.slice(start, end);
}

/** `host/owner/repo` of the address of a remote, whatever form it is written in; a path of this computer stays one. */
export function normalizeRemote(address: string): string {
  const trimmed = address.trim();
  const parts = partsOf(trimmed);
  // An address that cannot be parsed still loses its user and password.
  const [plain = ''] = (parts ? `${parts.host.toLowerCase()}/${withoutEnds(parts.rest)}` : trimmed.replace(/:\/\/.*@/, '://')).split(/[?#]/);
  const joined = parts || plain.length < 2 ? plain : `${plain.charAt(0)}${plain.slice(1).replace(/\/$/, '')}`;
  return joined.toLowerCase().endsWith('.git') ? joined.slice(0, -4) : joined;
}

/** The address of `origin`, else of the first remote. */
function remoteIn(config: string): string | null {
  const remotes: { name: string; url: string }[] = [];
  let name: string | null = null;
  for (const line of config.split('\n').map((one) => one.trim())) {
    if (line.startsWith('[')) name = line.startsWith('[remote "') ? line.slice(9, line.lastIndexOf('"')) : null;
    else if (name !== null) {
      const url = valueOf([line], 'url', '=');
      if (url) remotes.push({ name, url });
    }
  }
  return (remotes.find((one) => one.name === 'origin') ?? remotes[0])?.url ?? null;
}

/** The key of the repository a folder is in; its own path for a folder outside git, null for one that is gone. */
export function repositoryKeyOf(folder: string): string | null {
  const found = gitFoldersOf(folder);
  if (!found) return fs.existsSync(folder) ? path.resolve(folder) : null;
  const remote = remoteIn(read(path.join(found.common, 'config')) ?? '');
  if (remote !== null) return normalizeRemote(remote);
  return path.basename(found.common) === '.git' ? path.dirname(found.common) : found.top;
}

export const repositoryName = (key: string): string => path.basename(key) || key;

export interface RepositoryDeps {
  /** The folders of a project: its own and its attached ones. */
  foldersOf(projectId: string): readonly string[];
  projectIds(): string[];
}

export interface Repository {
  key: string;
  name: string;
  projectIds: string[];
  folders: string[];
}

export class Repositories {
  readonly #deps: RepositoryDeps;

  constructor(deps: RepositoryDeps) {
    this.#deps = deps;
  }

  /** The repositories attached to a project. */
  keysOf(projectId: string): string[] {
    return [...new Set(this.#deps.foldersOf(projectId).flatMap((folder) => repositoryKeyOf(folder) ?? []))];
  }

  all(): Repository[] {
    const found = new Map<string, Repository>();
    for (const projectId of this.#deps.projectIds()) {
      for (const folder of this.#deps.foldersOf(projectId)) {
        const key = repositoryKeyOf(folder);
        if (key === null) continue;
        const one = found.get(key) ?? { key, name: repositoryName(key), projectIds: [], folders: [] };
        if (!one.projectIds.includes(projectId)) one.projectIds.push(projectId);
        if (!one.folders.includes(folder)) one.folders.push(folder);
        found.set(key, one);
      }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  foldersOfKey(key: string): string[] {
    return this.all().find((one) => one.key === key)?.folders ?? [];
  }
}
