// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-branches.ts — git's branch actions, on Mercurial's bookmarks (and named branches, to move to).

import { newNameArg, remoteList, safeArg } from './hg-actions-args';
import { advanceTo, bookmarkNamed, branchExists, currentName, hg, isAncestor, isNamedBranch, namedHead, nodeById, requireRemote, updateTo, wdirNode } from './hg-actions-repo';
import type { HgAction, HgCtx } from './hg-actions-repo';
import { deleteRemoteBookmark, dropMarker, pullNode, remoteNode } from './hg-actions-remote';

const createBranch: HgAction = async (ctx, params) => {
  const name = newNameArg(params.name);
  if (await branchExists(ctx, name)) throw new Error(`Branch '${name}' already exists`);
  const node = await nodeById(ctx, params.commit);
  if (params.checkOut === true) {
    await updateTo(ctx, node);
    await hg(ctx, ['bookmark', '--', name]);
  } else await hg(ctx, ['bookmark', '--inactive', `--rev=${node}`, '--', name]);
  return { name };
};

const checkoutCommit: HgAction = async (ctx, params) => {
  await updateTo(ctx, await nodeById(ctx, params.commit));
  return { commit: params.commit };
};

const checkoutBranchImmediate: HgAction = async (ctx, params) => {
  const name = safeArg(params.name, 'branch');
  const mark = await bookmarkNamed(ctx, name);
  if (mark) await updateTo(ctx, mark.node, name);
  else if (await isNamedBranch(ctx, name)) await updateTo(ctx, await namedHead(ctx, name));
  else throw new Error(`Branch '${name}' does not exist`);
  return { name };
};

/** `git pull --ff-only` after the checkout: the bookmark follows the remote's, or nothing moves. */
async function fastForward(ctx: HgCtx, from: string, to: string): Promise<void> {
  if (await isAncestor(ctx, to, from)) return;
  if (!(await isAncestor(ctx, from, to))) throw new Error('Not possible to fast-forward, aborting.');
  await advanceTo(ctx, to);
}

const checkoutRemoteBranch: HgAction = async (ctx, params) => {
  const remote = await requireRemote(ctx, params.remote);
  const shortName = safeArg(params.shortName, 'branch');
  const name = params.name ? safeArg(params.name, 'branch') : shortName;
  const node = await remoteNode(ctx, remote, shortName);
  await pullNode(ctx, remote, node);
  const local = await bookmarkNamed(ctx, name);
  if (local) {
    await updateTo(ctx, local.node, name);
    await fastForward(ctx, local.node, node);
    return { name, collision: true };
  }
  newNameArg(name);
  await updateTo(ctx, node);
  await hg(ctx, ['bookmark', '--', name]);
  return { name, collision: false };
};

const renameBranch: HgAction = async (ctx, params) => {
  const oldName = safeArg(params.oldName, 'branch');
  if (!(await bookmarkNamed(ctx, oldName))) {
    if (await isNamedBranch(ctx, oldName)) throw new Error('Mercurial cannot rename a named branch: its name is stored in its commits.');
    throw new Error(`Branch '${oldName}' does not exist`);
  }
  const newName = newNameArg(params.newName);
  if (await branchExists(ctx, newName)) throw new Error(`Branch '${newName}' already exists`);
  await hg(ctx, ['bookmark', `--rename=${oldName}`, '--', newName]);
  return { oldName, newName };
};

/** The bookmark a delete names; the errors git gives for the branches it cannot delete. */
async function deletable(ctx: HgCtx, name: string, force: boolean): Promise<void> {
  if ((await currentName(ctx)) === name) throw new Error(`Cannot delete '${name}': it is the current branch`);
  const mark = await bookmarkNamed(ctx, name);
  if (!mark) {
    if (await isNamedBranch(ctx, name)) throw new Error('Mercurial cannot delete a named branch: it lives in its commits (close it instead).');
    throw new Error(`Branch '${name}' does not exist`);
  }
  if (!force && !(await isAncestor(ctx, mark.node, await wdirNode(ctx)))) throw new Error(`The branch '${name}' is not fully merged.`);
}

const deleteBranch: HgAction = async (ctx, params) => {
  const name = safeArg(params.name, 'branch');
  const remotes = remoteList(params.deleteOnRemotes);
  for (const remote of remotes) await requireRemote(ctx, remote);
  await deletable(ctx, name, params.forceDelete === true);
  await hg(ctx, ['bookmark', '--delete', '--', name]);
  const deletedOnRemotes: string[] = [];
  for (const remote of remotes) {
    if (!(await deleteRemoteBookmark(ctx, remote, name))) throw new Error(`Bookmark '${name}' does not exist on '${remote}'`);
    deletedOnRemotes.push(remote);
  }
  return { name, deletedOnRemotes };
};

const deleteRemoteBranch: HgAction = async (ctx, params) => {
  const remote = await requireRemote(ctx, params.remote);
  const shortName = safeArg(params.shortName, 'branch');
  if (await deleteRemoteBookmark(ctx, remote, shortName)) return { remote, shortName, staleTrackingRefRemoved: false };
  // Already gone there: only our own marker is left.
  if (!(await dropMarker(ctx, remote, shortName))) throw new Error(`Bookmark '${shortName}' does not exist on '${remote}'`);
  return { remote, shortName, staleTrackingRefRemoved: true };
};

export const BRANCH_ACTIONS: Readonly<Record<string, HgAction>> = {
  createBranch,
  checkoutCommit,
  checkoutBranchImmediate,
  checkoutRemoteBranch,
  renameBranch,
  deleteBranch,
  deleteRemoteBranch,
};
