// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph.ts — the History of a Mercurial repository: the twins of the reads of git-graph-service.ts, with the
// same payloads, so that the Git Graph view draws both. The repository's and the app's settings and the avatars
// are git-graph-service's own. hg has no reflog (includeReflogCommits) and no remote branches (showRemote).

import { readHg } from './hg-exec';
import { assertHash, hgRevset, rootOf, safeRelative } from './hg-graph-rev';
import { readHgRefs } from './hg-graph-refs';
import { labelCommits, pageHashes, readCommit, readCommits } from './hg-graph-log';
import { listShelves, shelfArgs } from './hg-graph-shelves';
import type { HgStash } from './hg-graph-shelves';
import { changedFiles, uncommittedChanges } from './hg-graph-changes';
import { configureWatch } from './hg-graph-watch';
import type { WatchContext } from './hg-graph-watch';
import { selectedRefs } from './git-graph-selection';
import { readVersionSide, readWorkingFile, refuseTooLong } from './git-graph-working-file';
import { messageOf } from '../common/unknown-values';
import type { GraphLogger, GraphOptions } from './git-graph-service';
import type { GraphUncommitted } from './git-graph-uncommitted';

let log: GraphLogger = console;

/** Wire where the change events and the log go, as git-graph-service's init. */
export function init(ctx: WatchContext = {}): void {
  log = ctx.log ?? console;
  configureWatch(ctx);
}

/** The shelves and the changes beside the commits: one that cannot be read is left out, not the whole graph. */
async function sideRows(dir: string, root: string, opts: GraphOptions): Promise<{ stashes: HgStash[]; uncommitted: GraphUncommitted | null }> {
  const failed =
    <T>(what: string, instead: T) =>
    (err: unknown): T => {
      log.info?.(`[hg-graph] ${what} failed`, messageOf(err));
      return instead;
    };
  const [stashes, uncommitted] = await Promise.all([opts.showStashes === false ? [] : listShelves(root).catch(failed<HgStash[]>('shelves', [])), opts.showUncommittedChanges === false ? null : uncommittedChanges(dir, root).catch(failed('uncommitted changes', null))]);
  return { stashes, uncommitted };
}

/** One page of the graph: commits, refs (null while refsUnchanged), shelves, the working directory, hasMore. */
export async function getProjectGitGraph(dir: string, opts: GraphOptions = {}) {
  const limit = Math.max(1, Math.min(5000, Number(opts.limit) || 300));
  const skip = Math.max(0, Number(opts.skip) || 0);
  const root = rootOf(dir);
  const { refs: known, headHash } = await readHgRefs(root);
  const selected = selectedRefs(known, opts);
  const hashes = await pageHashes(root, opts, selected, { skip, take: limit + 1 });
  const commits = await readCommits(root, hashes.slice(0, limit));
  labelCommits(commits, opts.refsUnchanged ? null : selected, headHash);
  // The refs go back whole (the dropdown lists them all) but for the tags while "Show Tags" is off.
  const whole = opts.showTags === false ? { ...known, tags: [] } : known;
  const { stashes, uncommitted } = await sideRows(dir, root, opts);
  return { ok: true, commits, refs: opts.refsUnchanged ? null : whole, stashes, uncommitted, hasMore: hashes.length > limit };
}

export async function getGitGraphCommitDetail(dir: string, hash: unknown) {
  const wanted = assertHash(hash, 'hash');
  const root = rootOf(dir);
  const where = await shelfArgs(root, [wanted]);
  const commit = await readCommit(root, wanted, where);
  const files = await changedFiles(root, [`--change=${commit.hash}`], where, false);
  return { ok: true, commit, files };
}

/** The files between two commits, or between a commit and the working directory (no toHash). */
export async function getGitGraphCompareDetail(dir: string, fromHash: unknown, toHash?: unknown) {
  const from = assertHash(fromHash, 'fromHash');
  const to = toHash === null || toHash === undefined ? null : assertHash(toHash, 'toHash');
  const root = rootOf(dir);
  const revs = [from, ...(to ? [to] : [])];
  const where = await shelfArgs(root, revs);
  const files = await changedFiles(
    root,
    revs.map((rev) => `--rev=${hgRevset(rev, 'revision')}`),
    where,
    !to,
  );
  return { ok: true, files };
}

async function fileAt(root: string, revset: string, relative: string, where: readonly string[]): Promise<string> {
  return readHg(['cat', `--rev=${revset}`, ...where, '--', `path:${relative}`], root, { raw: true });
}

export async function getGitGraphFileAtRevision(dir: string, rev: unknown, relPath: unknown) {
  const revset = hgRevset(rev, 'rev');
  const root = rootOf(dir);
  const { relative } = safeRelative(root, relPath);
  const content = await fileAt(root, revset, relative, await shelfArgs(root, [rev])).catch(refuseTooLong);
  return { ok: true, content };
}

/** A file's two sides: at fromRev, and at toRevOrNull or as it is on disk. A side without the file is empty. */
export async function getGitGraphFileDiffBetween(dir: string, fromRev: unknown, toRevOrNull: unknown, relPath: unknown) {
  const from = hgRevset(fromRev, 'fromRev');
  const onDisk = toRevOrNull === null || toRevOrNull === undefined;
  const to = onDisk ? null : hgRevset(toRevOrNull, 'toRev');
  const root = rootOf(dir);
  const { relative, absolute } = safeRelative(root, relPath);
  const where = await shelfArgs(root, [fromRev, toRevOrNull]);
  const older = await readVersionSide(fileAt(root, from, relative, where));
  if ('error' in older) return { ok: false, error: older.error };
  const newer = to === null ? await readWorkingFile(absolute) : await readVersionSide(fileAt(root, to, relative, where));
  if ('error' in newer) return { ok: false, error: newer.error };
  return { ok: true, oldContent: older.content, newContent: newer.content };
}

export { getGitGraphUserDetails, getGitGraphRemotes, getGitGraphTagDetails } from './hg-graph-info';
export { ensureRepoWatch, stopAllRepoWatches } from './hg-graph-watch';
export type { HgStash };
