// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-status.ts — the working directory of a Mercurial repository, in the shapes the Git side uses (git-parse.ts).
//
// Mercurial has no index. What the Changes view calls staged is Axiboard's own choice of the files the next
// commit takes: kept here, in memory, per repository (as TortoiseHg's checkboxes).

import fs from 'fs';
import path from 'path';
import { readHg, type HgOptions } from './hg-exec';
import type { PorcelainChange } from './git-parse';

/** The files chosen for the next commit, by repository folder. */
const chosen = new Map<string, Set<string>>();

function isDir(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** Whether `dir` is a Mercurial repository of its own. A search asks it of thousands of folders: it is one look at each. */
const isHgRoot = (dir: string): boolean => isDir(path.join(dir, '.hg'));

/** The root of the Mercurial repository `dir` is in, or null. A walk up the folders: no process to start. */
function hgRootOf(dir: string): string | null {
  let at = path.resolve(dir);
  for (;;) {
    if (isHgRoot(at)) return at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
}

/** The chosen files of a repository; `select` and `unselect` change them. */
function hgChosen(dir: string): ReadonlySet<string> {
  return chosen.get(dir) ?? new Set();
}

function hgChoose(dir: string, paths: readonly string[], on: boolean): void {
  const next = new Set(chosen.get(dir));
  for (const file of paths) {
    if (on) next.add(file);
    else next.delete(file);
  }
  if (next.size) chosen.set(dir, next);
  else chosen.delete(dir);
}

interface Entry {
  letter: string;
  path: string;
  source: string | null;
}

/** `hg status --copies -0`: "M path", and after an added file "  source" when it was copied or renamed. */
function parseStatus(output: string): Entry[] {
  const entries: Entry[] = [];
  for (const record of output.split('\0')) {
    if (record.length < 3) continue;
    const last = entries.at(-1);
    if (record.startsWith('  ') && last) last.source = record.slice(2);
    else entries.push({ letter: record.charAt(0), path: record.slice(2), source: null });
  }
  return entries;
}

/** The files `hg resolve --list` still marks unresolved ("U path"). */
function parseUnresolved(output: string): Set<string> {
  return new Set(
    output
      .split('\0')
      .filter((record) => record.startsWith('U '))
      .map((record) => record.slice(2)),
  );
}

const KINDS: Readonly<Record<string, [string, PorcelainChange['status']]>> = {
  M: ['M', 'modified'],
  A: ['A', 'added'],
  R: ['D', 'deleted'],
  '!': ['D', 'deleted'],
  '?': ['?', 'untracked'],
};

function changeOf(entry: Entry, on: boolean, renamed: boolean): PorcelainChange {
  const [letter, status] = KINDS[entry.letter] ?? ['M', 'modified'];
  const base = { path: entry.path, oldPath: entry.source };
  if (on) {
    const index = renamed ? 'R' : letter.replace('?', 'A');
    return { ...base, code: `${index} `, status: statusOfChosen(status, renamed), indexStatus: index, worktreeStatus: ' ', staged: true };
  }
  const worktree = renamed ? 'R' : letter;
  const code = letter === '?' ? '??' : ` ${worktree}`;
  return { ...base, code, status: renamed ? 'renamed' : status, indexStatus: letter === '?' ? '?' : ' ', worktreeStatus: letter === '?' ? '?' : worktree, staged: false };
}

function statusOfChosen(status: PorcelainChange['status'], renamed: boolean): PorcelainChange['status'] {
  if (renamed) return 'renamed';
  return status === 'untracked' ? 'added' : status;
}

function conflictOf(file: string): PorcelainChange {
  return { path: file, oldPath: null, code: 'UU', status: 'conflicted', indexStatus: 'U', worktreeStatus: 'U', staged: false };
}

/** The changes of `status` and `resolve` as the Git side's list: a rename is one entry, at its new path. */
function toChanges(entries: Entry[], unresolved: ReadonlySet<string>, on: ReadonlySet<string>): PorcelainChange[] {
  const gone = new Set(entries.filter((entry) => entry.letter === 'R' || entry.letter === '!').map((entry) => entry.path));
  const moved = new Set(entries.map((entry) => entry.source).filter((source) => source !== null && gone.has(source)));
  const changes = entries.filter((entry) => !(moved.has(entry.path) && gone.has(entry.path)) && !unresolved.has(entry.path)).map((entry) => changeOf(entry, on.has(entry.path), entry.source !== null && gone.has(entry.source)));
  return [...[...unresolved].map(conflictOf), ...changes];
}

/** The changes of the working directory of the repository at `dir`. */
async function hgStatus(dir: string, options: Pick<HgOptions, 'timeoutMs'> = {}): Promise<PorcelainChange[]> {
  const [status, resolved] = await Promise.all([readHg(['status', '--copies', '--print0'], dir, { ...options, raw: true }), readHg(['resolve', '--list', '--template={mergestatus} {path}\\0'], dir, { ...options, raw: true })]);
  const changes = toChanges(parseStatus(status), parseUnresolved(resolved), hgChosen(dir));
  const present = new Set(changes.map((change) => change.path));
  hgChoose(
    dir,
    [...hgChosen(dir)].filter((file) => !present.has(file)),
    false,
  );
  return changes;
}

export { hgRootOf, isHgRoot, hgChosen, hgChoose, hgStatus, parseStatus };
