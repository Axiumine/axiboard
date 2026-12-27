// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-network.ts — push, fetch (`hg pull`) and pull into the current branch.

import { revsetName } from './hg-exec';
import { newNameArg, remoteList, safeArg } from './hg-actions-args';
import { activeBookmark, advanceTo, bookmarkNamed, hg, isAncestor, isNamedBranch, remoteNames, requireRemote, wdirNode, workingBranch } from './hg-actions-repo';
import type { Bookmark, HgAction, HgCtx } from './hg-actions-repo';
import { dropMarker, network, pullKeepingCurrent, pullNode, remoteBookmarks, remoteNode } from './hg-actions-remote';

/**
 * `hg push -B` moves a remote bookmark wherever the local one is, backwards too: as git, refuse when the
 * remote's holds commits the local one does not.
 */
async function assertForward(ctx: HgCtx, remote: string, mark: Bookmark): Promise<void> {
  const theirs = (await remoteBookmarks(ctx, remote)).get(mark.name);
  if (theirs && !(await isAncestor(ctx, theirs, mark.node))) {
    throw new Error(`Updates were rejected: '${mark.name}' on '${remote}' has commits that yours does not (pull first, or force).`);
  }
}

/** What to push for this branch: its bookmark, else the head of the named branch. */
async function pushArgs(ctx: HgCtx, branch: string): Promise<{ mark: Bookmark | null; what: string }> {
  const mark = await bookmarkNamed(ctx, branch);
  if (mark) return { mark, what: `--bookmark=${branch}` };
  if (!(await isNamedBranch(ctx, branch))) throw new Error(`Branch '${branch}' does not exist`);
  return { mark: null, what: `--rev=max(branch(${revsetName(branch)}))` };
}

// Mercurial has no upstream to set: a push needs none.
const pushBranch: HgAction = async (ctx, params) => {
  const branch = safeArg(params.branch, 'branch');
  if (params.force === 'lease') throw new Error('Mercurial cannot force with a lease: pull first, or choose Force.');
  const force = params.force === 'force';
  const chosen = remoteList(params.remotes);
  const remotes = chosen.length ? chosen : ['default'];
  for (const remote of remotes) await requireRemote(ctx, remote);
  const { mark, what } = await pushArgs(ctx, branch);
  for (const remote of remotes) {
    if (mark && !force) await assertForward(ctx, remote, mark);
    await network(ctx, ['push', '--new-branch', ...(force ? ['--force'] : []), what, '--', remote]);
  }
  return { branch, pushed: remotes };
};

// Prune has nothing to do: Mercurial keeps no remote-tracking refs.
const fetchRemote: HgAction = async (ctx, params) => {
  const remote = await requireRemote(ctx, params.remote);
  await pullKeepingCurrent(ctx, remote);
  return { remote };
};

const fetchAllRemotes: HgAction = async (ctx) => {
  // default-push is where pushes go, not a place of its own to pull.
  for (const remote of (await remoteNames(ctx)).filter((name) => name !== 'default-push')) await pullKeepingCurrent(ctx, remote);
  return {};
};

const fetchIntoLocalBranch: HgAction = async (ctx, params) => {
  const remote = await requireRemote(ctx, params.remote);
  const shortName = safeArg(params.shortName, 'branch');
  const localName = safeArg(params.localName, 'branch');
  if ((await activeBookmark(ctx))?.name === localName) throw new Error(`Refusing to fetch into '${localName}': it is the current branch`);
  const old = await bookmarkNamed(ctx, localName);
  if (!old) newNameArg(localName);
  const node = await remoteNode(ctx, remote, shortName);
  await pullNode(ctx, remote, node);
  if (old && params.forceFetch !== true && !(await isAncestor(ctx, old.node, node))) {
    throw new Error(`Rejected (non-fast-forward): '${localName}' has commits that '${shortName}' on '${remote}' does not.`);
  }
  await hg(ctx, ['bookmark', '--force', '--inactive', `--rev=${node}`, '--', localName]);
  return { remote, shortName, localName };
};

/** What the default path holds for the current branch; refused when it has none. */
async function upstreamNode(ctx: HgCtx, name: string, bookmarked: boolean): Promise<string> {
  const none = `Nothing was pulled: '${name}' has no upstream branch.`;
  if (!(await remoteNames(ctx)).includes('default')) throw new Error(none);
  if (!bookmarked) {
    return remoteNode(ctx, 'default', name).catch((err: unknown) => {
      throw new Error(none, { cause: err });
    });
  }
  const node = (await remoteBookmarks(ctx, 'default')).get(name);
  if (!node) throw new Error(none);
  return node;
}

const pullCurrentBranch: HgAction = async (ctx, params) => {
  const active = await activeBookmark(ctx);
  const name = active?.name ?? (await workingBranch(ctx));
  const expected = params.expectedBranch;
  if (typeof expected === 'string' && expected && name !== expected) {
    throw new Error(`Nothing was pulled: the checked-out branch is now '${name}'. Check the branch above and pull again.`);
  }
  const node = await upstreamNode(ctx, name, active !== null);
  await pullKeepingCurrent(ctx, 'default');
  const here = await wdirNode(ctx);
  if (!(await isAncestor(ctx, node, here))) {
    if (!(await isAncestor(ctx, here, node))) throw new Error(`Nothing was merged: '${name}' and 'default' have diverged; merge or rebase them.`);
    await advanceTo(ctx, node);
    await dropMarker(ctx, 'default', name);
  }
  return { branch: name, upstream: `default/${name}` };
};

export const NETWORK_ACTIONS: Readonly<Record<string, HgAction>> = {
  pushBranch,
  fetchRemote,
  fetchAllRemotes,
  fetchIntoLocalBranch,
  pullCurrentBranch,
};
