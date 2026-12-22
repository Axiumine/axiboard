// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-changes.ts — what a share holds that is not committed or not pushed, for the panel opened before
// removing it. Read-only.

import fs from 'fs';
import path from 'path';
import { fileDiff, snapshot } from './hg';
import { readHg } from './hg-exec';
import { headOf } from './hg-share-state';
import { isDirectory } from './hg-share-repo';
import { requireProjectRepository } from './hg-share-list';
import type { CheckoutContext } from './hg-share-list';

const CHANGES_LIST_LIMIT = 2000;
const UNPUSHED_LIST_LIMIT = 200;
const COMMIT_TEMPLATE = '--template={node}\\0{node|short}\\0{author|person}\\0{date|hgdate}\\0{desc|firstline}\\0{diffstat}\\x1e';

type Checkout = Extract<Awaited<ReturnType<typeof snapshot>>, { git: true }>;

/** `{diffstat}`'s "files: +added/-removed", as git.ts counts them. */
function statOf(stat: string) {
  const [files = 0, insertions = 0, deletions = 0] = Array.from(stat.matchAll(/\d+/g), (found) => Number(found[0]));
  return { files, insertions, deletions };
}

/** A commit as git.ts parses one. */
function commitOf(record: string) {
  const [hash = '', shortHash = '', author = '', date = '', subject = '', stat = ''] = record.split('\0');
  return { hash, shortHash, author, time: Number.parseFloat(date) * 1000, subject, ...statOf(stat) };
}

/** Which commits count as not pushed, and against what: drafts with a default path, else what the main copy lacks. */
async function unpushedRange({ source, path: share, isMain }: CheckoutContext) {
  const pushTo = await readHg(['config', 'paths.default'], share, { allowExitCodes: [1] });
  if (pushTo) return { kind: 'upstream', base: 'default', revset: 'draft() and ::.' };
  if (isMain) return { kind: 'none', base: '', revset: '' };
  const main = await headOf(source);
  if (!main.node) return { kind: 'none', base: '', revset: '' };
  return { kind: 'local', base: main.bookmark || main.branch, revset: `::. - ::${main.node}` };
}

async function unpushedOf(found: CheckoutContext) {
  const { kind, base, revset } = await unpushedRange(found);
  if (!revset) return { kind, base, total: 0, commits: [], truncated: false };
  const output = await readHg(['log', `--rev=reverse((${revset}) - null)`, COMMIT_TEMPLATE], found.path, { raw: true });
  const records = output.split('\x1e').filter(Boolean);
  const commits = records.slice(0, UNPUSHED_LIST_LIMIT).map(commitOf);
  return { kind, base, total: records.length, commits, truncated: records.length > commits.length };
}

const ownShelves = (share: string): number => {
  try {
    return fs.readdirSync(path.join(share, '.hg', 'shelved')).filter((name) => name.endsWith('.patch')).length;
  } catch {
    return 0;
  }
};

async function requireCheckout(projectId: string, sharePath: unknown): Promise<CheckoutContext> {
  const found = await requireProjectRepository(projectId, sharePath);
  if (!isDirectory(found.path)) throw new Error('The worktree folder is gone');
  return found;
}

/** hg.ts snapshot of a checkout; throws for a folder that is not a Mercurial one. */
async function checkoutState(dir: string): Promise<Checkout> {
  const snap = await snapshot(dir, { commitLimit: 1 });
  if (!snap.git) throw new Error('That folder is not a Mercurial checkout');
  return snap;
}

/** The twin of worktrees.ts worktreeChanges; `hg` tells the panel that commits stay when the share goes. */
async function worktreeChanges(projectId: string, sharePath: unknown) {
  const found = await requireCheckout(projectId, sharePath);
  const [snap, unpushed, head] = await Promise.all([checkoutState(found.path), unpushedOf(found), headOf(found.path)]);
  return {
    ok: true,
    hg: true,
    path: found.path,
    isMain: found.isMain,
    branch: snap.branch,
    detached: !found.isMain && !head.bookmark,
    head: snap.head,
    locked: false,
    operation: snap.operation,
    ahead: null,
    behind: null,
    changes: snap.changes.slice(0, CHANGES_LIST_LIMIT),
    changesTotal: snap.changes.length,
    stats: snap.stats,
    lastCommit: snap.commits[0] ?? null,
    unpushed,
    shelved: found.isMain ? 0 : ownShelves(found.path),
  };
}

/** The diff of one uncommitted file of a share, against its parent. */
async function worktreeFileDiff(projectId: string, sharePath: unknown, filePath: unknown) {
  const found = await requireCheckout(projectId, sharePath);
  return { ok: true, ...(await fileDiff(found.path, typeof filePath === 'string' ? filePath : '')) };
}

export { checkoutState, worktreeChanges, worktreeFileDiff };
