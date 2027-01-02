// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-remote.ts — what a Mercurial action does with a remote: push and pull, and its bookmarks.
//
// Mercurial keeps no remote-tracking refs. A remote's bookmarks are asked to the remote itself; a pull moves
// the local bookmarks that fast-forward and keeps the ones that diverged as name@remote.

import { messageOf } from '../common/unknown-values';
import { safeArg } from './hg-actions-args';
import { activeBookmark, bookmarkNamed, hg, nodesOf, wdirNode } from './hg-actions-repo';
import type { HgCtx } from './hg-actions-repo';

/** How many lines of what hg said a failed push or pull keeps. */
const ERROR_LINES = 10;

/** Hand `sink` the whole lines of a stream that arrives in pieces. */
function byLines(sink: (line: string) => void): (text: string) => void {
  let rest = '';
  return (text) => {
    const parts = (rest + text).split(/\r\n|\r|\n/);
    rest = String(parts.pop());
    for (const part of parts) if (part.trim()) sink(part.trim());
  };
}

/** A push or a pull: exit 1 is "nothing to do"; hg's messages are its progress, and the end of them its error. */
export async function network(ctx: HgCtx, args: readonly string[]): Promise<void> {
  const progress = ctx.onProgress && byLines(ctx.onProgress);
  try {
    await hg(ctx, ['--config=ui.message-output=stderr', ...args], { allowExitCodes: [1], hooked: true, ...(progress && { onProgress: progress }) });
  } catch (err) {
    const lines = messageOf(err)
      .split(/\r\n|\r|\n/)
      .filter(Boolean)
      .slice(-ERROR_LINES);
    // `ofPush`: a push that is stopped has to say that what it sent may have arrived.
    throw Object.assign(new Error(lines.join('\n').replace(/^abort: /gm, ''), { cause: err }), { ofPush: args[0] === 'push' });
  }
}

/** The address a remote is pushed to, as configured (with its password, which `hg paths` would hide). */
async function remoteUrl(ctx: HgCtx, remote: string): Promise<string> {
  const read = (key: string): Promise<string> => hg(ctx, ['config', `paths.${key}`], { allowExitCodes: [1] });
  return (await read(`${remote}:pushurl`)) || read(remote);
}

/** The bookmarks of the remote, by name. */
export async function remoteBookmarks(ctx: HgCtx, remote: string): Promise<Map<string, string>> {
  const out = await hg(ctx, ['debugpushkey', '--', await remoteUrl(ctx, remote), 'bookmarks']);
  return new Map(
    out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const at = line.lastIndexOf('\t');
        return [line.slice(0, at), line.slice(at + 1).trim()];
      }),
  );
}

/** The commit a bookmark, or a named branch, of the remote is on. */
export async function remoteNode(ctx: HgCtx, remote: string, name: string): Promise<string> {
  const mark = (await remoteBookmarks(ctx, remote)).get(name);
  if (mark) return mark;
  try {
    return await hg(ctx, ['identify', '--debug', '--id', `--rev=${safeArg(name, 'branch')}`, '--', remote]);
  } catch (err) {
    throw new Error(`'${name}' does not exist on '${remote}'`, { cause: err });
  }
}

/** Bring one commit of the remote here, moving no local bookmark. */
export async function pullNode(ctx: HgCtx, remote: string, node: string): Promise<void> {
  if ((await nodesOf(ctx, `id("${node}")`)).length) return;
  await network(ctx, ['pull', `--config=paths.${remote}:bookmarks.mode=ignore`, `--rev=${node}`, '--', remote]);
}

/**
 * Pull everything, leaving the checked-out bookmark where it was, as a git fetch does: when the pull moved it
 * ahead of the working directory, the new place is kept as name@remote.
 */
export async function pullKeepingCurrent(ctx: HgCtx, remote: string): Promise<void> {
  const active = await activeBookmark(ctx);
  await network(ctx, ['pull', '--', remote]);
  if (!active) return;
  const now = await bookmarkNamed(ctx, active.name);
  if (!now || now.node === active.node) return;
  await hg(ctx, ['bookmark', '--force', '--inactive', `--rev=${now.node}`, '--', `${active.name}@${remote}`]);
  await hg(ctx, ['bookmark', '--force', `--rev=${active.node}`, '--', active.name]);
  if ((await wdirNode(ctx)) === active.node) await hg(ctx, ['bookmark', '--', active.name]);
}

/** Delete the local marker name@remote, when there is one. */
export async function dropMarker(ctx: HgCtx, remote: string, name: string): Promise<boolean> {
  const marker = `${name}@${remote}`;
  if (!(await bookmarkNamed(ctx, marker))) return false;
  await hg(ctx, ['bookmark', '--delete', '--', marker]);
  return true;
}

/** Delete a bookmark on the remote, leaving the local one; false when the remote has none of that name. */
export async function deleteRemoteBookmark(ctx: HgCtx, remote: string, name: string): Promise<boolean> {
  const old = (await remoteBookmarks(ctx, remote)).get(name);
  if (!old) return false;
  const url = await remoteUrl(ctx, remote);
  try {
    await hg(ctx, ['debugpushkey', '--', url, 'bookmarks', name, old, '']);
  } catch (err) {
    throw new Error(`'${remote}' refused to delete bookmark '${name}'`, { cause: err });
  }
  await dropMarker(ctx, remote, name);
  return true;
}
