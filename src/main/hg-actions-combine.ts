// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-combine.ts — merge, rebase, graft (git's cherry-pick) and backout (git's revert).

import { safeArg } from './hg-actions-args';
import type { Params } from './hg-actions-args';
import { advanceTo, hg, isAncestor, logLines, nodeById, parentsOf, requireRemote, wdirNode, workingBranch } from './hg-actions-repo';
import type { HgAction, HgCtx } from './hg-actions-repo';
import { pullNode, remoteNode } from './hg-actions-remote';
import { targetNode } from './hg-actions-target';

const NO_SQUASH = 'Mercurial cannot squash a merge: a merge commit always records both of its parents.';
const MERGED: Readonly<Record<string, string>> = { hash: 'commit', branch: 'branch', tag: 'tag', 'remote-branch': 'remote branch' };

interface MergeChoices {
  noFastForward: boolean;
  noCommit: boolean;
  message: string;
}

/** Merge `node` into the working directory, as git does: nothing when it is in, a fast-forward when it can be. */
async function mergeNode(ctx: HgCtx, node: string, { noFastForward, noCommit, message }: MergeChoices): Promise<void> {
  const here = await wdirNode(ctx);
  if (await isAncestor(ctx, node, here)) return;
  const forward = (await isAncestor(ctx, here, node)) && (await logLines(ctx, node, '{branch}'))[0] === (await workingBranch(ctx));
  if (forward) {
    if (noFastForward) throw new Error('Mercurial cannot make a merge commit with a descendant on the same branch: untick that option to move to it.');
    await advanceTo(ctx, node);
    return;
  }
  await hg(ctx, ['merge', `--rev=${node}`]);
  if (!noCommit) await hg(ctx, ['commit', `--message=${message}`], { hooked: true });
}

const merge: HgAction = async (ctx, params) => {
  if (params.squash === true) throw new Error(NO_SQUASH);
  const node = await targetNode(ctx, params);
  const name = params.refType === 'remote-branch' ? `${String(params.remote)}/${String(params.ref)}` : String(params.ref);
  await mergeNode(ctx, node, {
    noFastForward: params.noFastForward === true,
    noCommit: params.noCommit === true,
    message: `Merge ${MERGED[String(params.refType)]} '${name}'`,
  });
  return { ref: params.ref };
};

const pullBranch: HgAction = async (ctx, params) => {
  if (params.squash === true) throw new Error(NO_SQUASH);
  const remote = await requireRemote(ctx, params.remote);
  const shortName = safeArg(params.shortName, 'branch');
  const node = await remoteNode(ctx, remote, shortName);
  await pullNode(ctx, remote, node);
  const message = `Merge branch '${shortName}' of ${remote}`;
  await mergeNode(ctx, node, { noFastForward: params.noFastForward === true, noCommit: false, message });
  return { remote, shortName };
};

// Git's "ignore date" has no equivalent: a Mercurial rebase keeps the commits' dates.
const rebase: HgAction = async (ctx, params) => {
  const target = await targetNode(ctx, params, 'upstream');
  const here = await wdirNode(ctx);
  if (await isAncestor(ctx, target, here)) return { upstream: params.upstream };
  if (await isAncestor(ctx, here, target)) await advanceTo(ctx, target);
  else await hg(ctx, ['rebase', '--config=extensions.rebase=', `--rev=only(., ${target})`, `--dest=${target}`]);
  return { upstream: params.upstream };
};

const rebaseInteractive: HgAction = () => Promise.reject(new Error('Interactive rebase is not supported for Mercurial: it has histedit, which Axiboard does not drive.'));

/** A commit and the parent it is compared with: a merge needs one picked, another takes none. */
async function picked(ctx: HgCtx, params: Params, verb: string): Promise<{ node: string; parent: string | null }> {
  const node = await nodeById(ctx, params.commit);
  const parents = await parentsOf(ctx, node);
  if (parents.length >= 2 && !params.parent) throw new Error(`This is a merge commit — pick which parent to ${verb} against`);
  if (parents.length < 2 && params.parent) throw new Error('Only a merge commit takes a parent number');
  if (!params.parent) return { node, parent: null };
  const parent = parents[Number(params.parent) - 1];
  if (!parent) throw new Error(`Invalid parent number '${Number(params.parent)}'`);
  return { node, parent };
}

const cherryPick: HgAction = async (ctx, params) => {
  const { node, parent } = await picked(ctx, params, 'cherry-pick');
  const args = ['graft', `--rev=${node}`];
  if (params.noCommit === true) args.push('--no-commit');
  if (params.recordOrigin === true) args.push('--log');
  if (parent) args.push(`--base=${parent}`);
  await hg(ctx, args);
  return { commit: params.commit };
};

const revert: HgAction = async (ctx, params) => {
  const { node, parent } = await picked(ctx, params, 'revert');
  const args = ['backout', `--rev=${node}`, `--message=Backed out changeset ${node.slice(0, 12)}`];
  if (parent) args.push(`--parent=${parent}`);
  await hg(ctx, args);
  return { commit: params.commit };
};

export const COMBINE_ACTIONS: Readonly<Record<string, HgAction>> = { merge, pullBranch, rebase, rebaseInteractive, cherryPick, revert };
