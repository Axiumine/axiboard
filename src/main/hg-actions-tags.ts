// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-tags.ts — tags. In Mercurial a tag is a line of .hgtags that a commit of its own adds or removes:
// sharing one means pushing that commit, and with it everything under it. So a push that would publish other
// work is refused. Git's lightweight tag is Mercurial's local tag, which no push carries.

import { newNameArg, remoteList, safeArg, textOf } from './hg-actions-args';
import { hg, logLines, nodeById, remoteNames, requireRemote, tagNamed } from './hg-actions-repo';
import type { HgAction, HgCtx, Tag } from './hg-actions-repo';
import { network } from './hg-actions-remote';

/**
 * Refuse when pushing `rev` to `remote` would publish more than the tagged commit (when there is one), what is
 * under it, and commits that only change .hgtags.
 */
async function assertPublishesOnlyTags(ctx: HgCtx, remote: string, rev: string, tagged: string | null): Promise<void> {
  const under = tagged ? ` - ::${tagged}` : '';
  const files = await logLines(ctx, `(::${rev} and outgoing("${remote}"))${under}`, '"{join(files, "\t")}"');
  const extra = files.filter((line) => line !== '".hgtags"').length;
  if (extra) {
    throw new Error(`Nothing was pushed: tags are commits in Mercurial, and pushing this one to '${remote}' would also publish ${extra} other commit(s); push the branch first.`);
  }
}

/** The commit that last wrote this tag's line into .hgtags. */
async function tagCommit(ctx: HgCtx, tag: Tag): Promise<string> {
  const args = ['log', '--rev=reverse(file("path:.hgtags") and not merge())', '--patch', '--template=\\x01{node}\n', '--', 'path:.hgtags'];
  const log = await hg(ctx, args, { raw: true });
  const added = `\n+${tag.node} ${tag.name}\n`;
  const found = log.split('\x01').find((entry) => entry.includes(added));
  if (!found) throw new Error(`The commit that added tag '${tag.name}' was not found in .hgtags`);
  return found.slice(0, found.indexOf('\n'));
}

async function pushTagTo(ctx: HgCtx, tag: Tag, remote: string): Promise<void> {
  const commit = await tagCommit(ctx, tag);
  await assertPublishesOnlyTags(ctx, remote, commit, tag.node);
  await network(ctx, ['push', '--new-branch', `--rev=${commit}`, '--', remote]);
}

/** The remotes a dialog ticked, all of them checked before anything happens. */
async function ticked(ctx: HgCtx, value: unknown): Promise<string[]> {
  const remotes = remoteList(value);
  for (const remote of remotes) await requireRemote(ctx, remote);
  return remotes;
}

async function existingTag(ctx: HgCtx, value: unknown): Promise<Tag> {
  const name = safeArg(value, 'tag');
  const tag = await tagNamed(ctx, name);
  if (!tag) throw new Error(`Tag '${name}' does not exist`);
  return tag;
}

const addTag: HgAction = async (ctx, params) => {
  const name = newNameArg(params.name);
  if (await tagNamed(ctx, name)) throw new Error(`Tag '${name}' already exists`);
  const node = await nodeById(ctx, params.commit);
  const local = (params.type ?? 'annotated') !== 'annotated';
  const message = textOf(params.message);
  if (!local && !message.trim()) throw new Error('An annotated tag requires a message');
  const remotes = await ticked(ctx, params.pushToRemotes);
  if (local && remotes.length) throw new Error('Mercurial cannot push a lightweight tag (it is a local tag): make an annotated one to share it.');
  await hg(ctx, ['tag', `--rev=${node}`, local ? '--local' : `--message=${message}`, '--', name]);
  for (const remote of remotes) await pushTagTo(ctx, { name, node, local }, remote);
  return { name, pushedTo: remotes };
};

/** Where a tag goes when the dialog names no remote: the default path, else the first one. */
async function defaultRemote(ctx: HgCtx): Promise<string> {
  const names = await remoteNames(ctx);
  const name = names.includes('default') ? 'default' : names[0];
  if (!name) throw new Error('This repository has no remote to push the tag to');
  return name;
}

const pushTag: HgAction = async (ctx, params) => {
  const tag = await existingTag(ctx, params.tagName);
  if (tag.local) throw new Error(`Mercurial cannot push '${tag.name}': it is a local tag, which only this repository has.`);
  const chosen = await ticked(ctx, params.remotes);
  const remotes = chosen.length ? chosen : [await defaultRemote(ctx)];
  for (const remote of remotes) await pushTagTo(ctx, tag, remote);
  return { tagName: tag.name, pushed: remotes };
};

const deleteTag: HgAction = async (ctx, params) => {
  const tag = await existingTag(ctx, params.name);
  const remotes = await ticked(ctx, params.deleteOnRemotes);
  if (tag.local) {
    if (remotes.length) throw new Error(`Mercurial has '${tag.name}' on no remote: it is a local tag.`);
    await hg(ctx, ['tag', '--local', '--remove', '--', tag.name]);
    return { name: tag.name, deletedOnRemotes: [] };
  }
  // The removal is pushed with all that is under it: checked before anything changes.
  for (const remote of remotes) await assertPublishesOnlyTags(ctx, remote, '.', null);
  await hg(ctx, ['tag', '--remove', '--', tag.name]);
  for (const remote of remotes) await network(ctx, ['push', '--new-branch', '--rev=.', '--', remote]);
  return { name: tag.name, deletedOnRemotes: remotes };
};

export const TAG_ACTIONS: Readonly<Record<string, HgAction>> = { addTag, pushTag, deleteTag };
