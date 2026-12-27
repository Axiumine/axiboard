// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-changes.ts — the files a commit, a comparison or the working directory changes, with the lines each
// adds and removes. hg gives no count per file, so they are counted on its git-format patch.

import { readHg } from './hg-exec';
import { hgStatus, parseStatus } from './hg-status';
import { untrackedLineCounts } from './git-untracked-stats';
import type { GraphChangedFile, GraphUncommitted } from './git-graph-uncommitted';

interface LineCounts {
  insertions: number;
  deletions: number;
}

/** The path of a `--- a/…` or `+++ b/…` line; hg ends one that has a space with a tab. */
const patchPath = (line: string): string => line.slice(6).replace(/\t$/, '');

/** The lines added and removed of each file that has hunks in a git-format patch. */
function patchLineCounts(patch: string): Map<string, LineCounts> {
  const byPath = new Map<string, LineCounts>();
  let counts: LineCounts = { insertions: 0, deletions: 0 };
  let from = '';
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) inHunk = false;
    else if (line.startsWith('@@')) inHunk = true;
    else if (inHunk) {
      if (line.startsWith('+')) counts.insertions += 1;
      else if (line.startsWith('-')) counts.deletions += 1;
    } else if (line.startsWith('--- a/')) from = patchPath(line);
    else if (line.startsWith('+++ ')) {
      counts = { insertions: 0, deletions: 0 };
      byPath.set(line.startsWith('+++ b/') ? patchPath(line) : from, counts);
    }
  }
  return byPath;
}

/** A patch too big to hold gives no counts: the files are listed all the same. */
async function readCounts(root: string, args: readonly string[]): Promise<Map<string, LineCounts>> {
  return patchLineCounts(await readHg(['diff', '--git', ...args], root, { raw: true }).catch(() => ''));
}

/** The status letters that are not a plain modification. */
const STATUSES: Readonly<Record<string, string>> = { A: 'added', R: 'deleted', '!': 'deleted', '?': 'untracked' };

/** `hg status` as git's list: a file added from one that is gone is a rename; a copy is an added file. */
function filesOf(output: string): GraphChangedFile[] {
  const entries = parseStatus(output);
  const gone = new Set(entries.filter((entry) => entry.letter === 'R' || entry.letter === '!').map((entry) => entry.path));
  const moved = new Set(entries.flatMap((entry) => (entry.source !== null && gone.has(entry.source) ? [entry.source] : [])));
  return entries
    .filter((entry) => !(gone.has(entry.path) && moved.has(entry.path)))
    .map((entry) => {
      const renamed = entry.source !== null && moved.has(entry.source);
      const status = renamed ? 'renamed' : (STATUSES[entry.letter] ?? 'modified');
      return { path: entry.path, oldPath: renamed ? entry.source : null, status, insertions: 0, deletions: 0 };
    });
}

/** The counts onto the files. With the working directory (`local`), a new file the patch lacks is counted on disk. */
async function withCounts(root: string, files: GraphChangedFile[], counts: Map<string, LineCounts>, local: boolean): Promise<GraphChangedFile[]> {
  const fresh = local ? files.filter((file) => (file.status === 'untracked' || file.status === 'added') && !counts.has(file.path)).map((file) => file.path) : [];
  const lines = await untrackedLineCounts(root, fresh);
  return files.map((file) => ({ ...file, insertions: lines.get(file.path) ?? 0, ...counts.get(file.path) }));
}

/**
 * The files between two sides: `revs` are the `--change` or `--rev` options, `where` what reaches a shelve,
 * `local` whether the newer side is the working directory.
 */
async function changedFiles(root: string, revs: readonly string[], where: readonly string[], local: boolean): Promise<GraphChangedFile[]> {
  const args = [...revs, ...where];
  const [status, counts] = await Promise.all([readHg(['status', '--copies', '--print0', ...args], root, { raw: true }), readCounts(root, args)]);
  return withCounts(root, filesOf(status), counts, local);
}

/** The changes of the working directory with their line counts, or null when it is clean. */
async function uncommittedChanges(dir: string, root: string): Promise<GraphUncommitted | null> {
  const changes = await hgStatus(dir);
  if (!changes.length) return null;
  const files = changes.map((change) => ({ path: change.path, oldPath: change.oldPath, status: change.status, insertions: 0, deletions: 0 }));
  const counted = await withCounts(root, files, await readCounts(root, []), true);
  return { changeCount: counted.length, changes: counted, stagedCount: changes.filter((change) => change.staged).length };
}

export { patchLineCounts, changedFiles, uncommittedChanges };
