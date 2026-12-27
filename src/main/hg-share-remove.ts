// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-remove.ts — taking shares away, and moving one. Removing never loses work unasked: a share with
// anything only its folder holds is refused until forced, and its commits and bookmarks stay in the repository.

import fs from 'fs';
import path from 'path';
import { addRecord, dropRecord, isDirectory, readRecords, removeShareFolder, samePath } from './hg-share-repo';
import { SHARE_EXTENSION, bookmark, bookmarksOf, headOf, workAtRisk } from './hg-share-state';
import { readHg } from './hg-exec';
import { ctx, holdersOf, requireProjectRepository, requireProjectShare, settingsFor } from './hg-share-list';
import type { CheckoutContext } from './hg-share-list';
import { hookEnv, runHook } from './hg-share-create';
import { mapLimit, resolveUserPath } from './worktrees';
import type { RemoveWorktreeOptions } from './worktrees';
import { messageOf } from '../common/unknown-values';
import { leaveEveryProject, moveInEveryProject, worktreeUses } from './worktree-folders';

const CONCURRENCY = 6;
/** The base "Remove merged" starts on when no bookmark @ says which line is the main one. */
const MAIN_CHECKOUT = 'main checkout';

/** The answer that keeps a share with work of its own; only plain changes say `dirty`, which the dialog words itself. */
function refusal(risk: { changes: boolean; what: string }) {
  if (risk.changes) return { error: 'The worktree has uncommitted changes', dirty: true };
  return { error: `The share has ${risk.what}, which would be lost with it. Move that out first, or tick "Discard its uncommitted changes" to remove it anyway.` };
}

/** Delete a bookmark no checkout is on; the commits stay in the repository. */
async function deleteBookmark(source: string, checkouts: readonly string[], name: string): Promise<string> {
  if (!(await bookmarksOf(source)).some((item) => item.name === name)) return `No bookmark named ${name || '(empty)'}`;
  const holder = (await holdersOf(checkouts)).get(name);
  if (holder) return `${name} is checked out in ${holder}`;
  await bookmark(source, ['--delete', '--', name]);
  return '';
}

/** Run the pre-remove command; the answer that keeps the share when it fails, else null. */
async function preRemove(projectId: string, found: CheckoutContext, branch: string, skip: boolean) {
  const command = settingsFor(projectId).preRemoveCmd;
  if (!command || skip) return null;
  const ran = await runHook('pre-remove', command, found.path, hookEnv(found.path, found.source, branch));
  return ran.ok ? null : { error: `${ran.error}: the worktree was kept`, hookFailed: true, output: ran.output };
}

/** What keeps the share where it is: work of its own unless forced, or a pre-remove command that fails. */
async function keptBecause(projectId: string, found: CheckoutContext, branch: string, opts: RemoveWorktreeOptions) {
  if (!opts.force) {
    const risk = await workAtRisk(found.path);
    if (risk.what) return refusal(risk);
  }
  return preRemove(projectId, found, branch, !!opts.skipPreRemove);
}

/** Delete the share's folder unless something keeps it; then the answer that says why, else null. */
async function removeFolder(projectId: string, found: CheckoutContext, branch: string, opts: RemoveWorktreeOptions) {
  const kept = await keptBecause(projectId, found, branch, opts);
  if (kept) return kept;
  try {
    removeShareFolder(found.path, found.source);
  } catch (err) {
    return { error: messageOf(err) };
  }
  return null;
}

/** Delete the removed share's bookmark when asked: what worktrees.ts answers about the branch. */
async function alsoDelete({ source, checkouts, path: share }: CheckoutContext, name: string, wanted: boolean) {
  if (!wanted) return { branchDeleted: false, branchError: null };
  const error = await deleteBookmark(
    source,
    checkouts.filter((item) => item !== share),
    name,
  );
  return { branchDeleted: !error, branchError: error || null };
}

/** The twin of worktrees.ts removeWorktree. A share whose folder is gone only has its record to forget. */
async function removeWorktree(projectId: string, sharePath: unknown, opts: RemoveWorktreeOptions = {}) {
  const found = await requireProjectShare(projectId, sharePath);
  const exists = isDirectory(found.path);
  const branch = exists ? (await headOf(found.path)).bookmark : '';
  const uses = worktreeUses(ctx().db, found.path);
  const kept = exists ? await removeFolder(projectId, found, branch, opts) : null;
  if (kept) return kept;
  dropRecord(found.source, found.path);
  ctx().log?.info?.(`[hg-shares] removed ${found.path}`);
  await leaveEveryProject(ctx().projects, uses);
  const wanted = !!opts.deleteBranch && !!branch;
  return { ok: true, branch, unmerged: false, ...(await alsoDelete(found, branch, wanted)) };
}

/** Deleting a bookmark keeps its commits, so there is nothing to force. */
async function deleteBranch(projectId: string, repoPath: unknown, name: unknown) {
  const { source, checkouts } = await requireProjectRepository(projectId, repoPath);
  const error = await deleteBookmark(source, checkouts, typeof name === 'string' ? name.trim() : '');
  return error ? { error } : { ok: true };
}

/** The base picked, as the changeset it stands for. */
async function baseOf(source: string, wanted: unknown) {
  const bookmarks = await bookmarksOf(source);
  const picked = typeof wanted === 'string' ? wanted.trim() : '';
  const base = picked || (bookmarks.some((item) => item.name === '@') ? '@' : MAIN_CHECKOUT);
  const node = base === MAIN_CHECKOUT ? (await headOf(source)).node : bookmarks.find((item) => item.name === base)?.node;
  return { base, node };
}

/** A share on a merged bookmark: whether it can go now, and whether nothing was done in it yet. */
async function mergedEntry(source: string, share: string, branch: string, node: string) {
  const { changes, what } = await workAtRisk(share);
  const start = readRecords(source).find((record) => samePath(record.path, share))?.start;
  const reason = what && `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  return { path: share, branch, exists: true, dirty: changes, locked: false, eligible: !reason, reason, fresh: start === node };
}

/** The shares whose bookmark is already part of the base. */
async function mergedWorktrees(projectId: string, repoPath: unknown, wanted?: unknown) {
  const { source, checkouts } = await requireProjectRepository(projectId, repoPath);
  const { base, node } = await baseOf(source, wanted);
  if (!node) return { error: base === MAIN_CHECKOUT ? 'This repository has no commit yet' : `No bookmark named ${base}` };
  const nodes = new Map((await bookmarksOf(source)).map((item) => [item.name, item.node]));
  const ancestors = await readHg([SHARE_EXTENSION, 'log', `--rev=bookmark() and ::${node}`, '--template={node}\\n'], source);
  // No '' among them: it is what a name the repository does not have stands at.
  const merged = new Set(ancestors.split('\n').filter(Boolean));
  const held = [...(await holdersOf(checkouts.filter((item) => item !== source)))];
  // A share with bookmarks of its own holds names the repository does not have.
  const candidates = held.map(([name, share]) => ({ name, share, at: nodes.get(name) ?? '' })).filter(({ name, at }) => name !== base && merged.has(at));
  const worktrees = await mapLimit(candidates, CONCURRENCY, ({ name, share, at }) => mergedEntry(source, share, name, at));
  return { ok: true, base, worktrees };
}

/** Why the share cannot move there, or '' when it can. */
function cannotMove(share: string, target: string): string {
  if (!isDirectory(share)) return 'The worktree folder is missing: remove its record instead';
  if (!target) return 'Choose where to move the worktree';
  if (fs.existsSync(target)) return `${target} already exists`;
  const link = fs.readFileSync(path.join(share, '.hg', 'sharedpath'), 'utf8');
  return path.isAbsolute(link) ? '' : 'This share was made with a relative path, which moving would break';
}

function moveFolder(share: string, target: string): string {
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(share, target);
    return '';
  } catch (err) {
    return messageOf(err);
  }
}

function moveRecord(source: string, share: string, target: string): void {
  const start = readRecords(source).find((record) => samePath(record.path, share))?.start ?? '';
  dropRecord(source, share);
  addRecord(source, { path: target, start });
}

/** Move a share's folder, carrying its record and every project's row and cwds along. */
async function moveWorktree(projectId: string, sharePath: unknown, newPath: unknown) {
  const found = await requireProjectShare(projectId, sharePath);
  const target = resolveUserPath(newPath, path.dirname(found.path));
  if (target && samePath(target, found.path)) return { ok: true, path: found.path };
  const uses = worktreeUses(ctx().db, found.path);
  const why = cannotMove(found.path, target) || moveFolder(found.path, target);
  if (why) return { error: why };
  moveRecord(found.source, found.path, target);
  ctx().log?.info?.(`[hg-shares] moved ${found.path} to ${target}`);
  await moveInEveryProject(ctx().projects, uses, target);
  return { ok: true, path: target };
}

export { removeWorktree, deleteBranch, mergedWorktrees, moveWorktree };
