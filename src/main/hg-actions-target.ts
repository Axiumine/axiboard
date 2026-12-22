// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-target.ts — the commit a merge, a rebase or an archive names: {ref, refType, remote} of the page.

import { safeArg } from './hg-actions-args';
import type { Params } from './hg-actions-args';
import { bookmarkNamed, isNamedBranch, namedHead, nodeById, nodesOf, requireRemote, tagNamed } from './hg-actions-repo';
import type { HgCtx } from './hg-actions-repo';
import { remoteNode } from './hg-actions-remote';

/** The commit of a branch: a bookmark, else a named branch. */
async function branchNode(ctx: HgCtx, ref: unknown): Promise<string> {
  const name = safeArg(ref, 'branch');
  const mark = await bookmarkNamed(ctx, name);
  if (mark) return mark.node;
  if (await isNamedBranch(ctx, name)) return namedHead(ctx, name);
  throw new Error(`Branch '${name}' does not exist`);
}

async function tagNode(ctx: HgCtx, ref: unknown): Promise<string> {
  const name = safeArg(ref, 'tag');
  const tag = await tagNamed(ctx, name);
  if (!tag) throw new Error(`Tag '${name}' does not exist`);
  return tag.node;
}

/** A remote's branch: the marker name@remote a pull left, else what the remote says, once it is here. */
async function remoteBranchNode(ctx: HgCtx, ref: unknown, remote: unknown): Promise<string> {
  const path = await requireRemote(ctx, remote);
  const name = safeArg(ref, 'branch');
  const marker = await bookmarkNamed(ctx, `${name}@${path}`);
  if (marker) return marker.node;
  const node = await remoteNode(ctx, path, name);
  if (!(await nodesOf(ctx, `id("${node}")`)).length) throw new Error(`Fetch '${path}' first: '${name}' is not here yet`);
  return node;
}

/** The node of the ref of `params`, whose key is `key` (merge says ref, rebase says upstream). */
export async function targetNode(ctx: HgCtx, params: Params, key: 'ref' | 'upstream' = 'ref'): Promise<string> {
  const ref = params[key];
  const { refType, remote } = params;
  if (refType === 'hash') return nodeById(ctx, ref);
  if (refType === 'branch') return branchNode(ctx, ref);
  if (refType === 'tag') return tagNode(ctx, ref);
  if (refType === 'remote-branch') return remoteBranchNode(ctx, ref, remote);
  throw new Error(`Unknown refType '${String(refType)}'`);
}
