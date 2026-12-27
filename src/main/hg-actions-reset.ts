// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-reset.ts — the actions that take work away: drop, reset, discard and clean.
//
// A strip keeps Mercurial's backup bundle (.hg/strip-backup), and takes only what nothing else holds: a commit
// under another head, bookmark or tag stays, as git keeps it under another branch.

import fs from 'fs';
import path from 'path';
import { toGitPath } from './git';
import { hgChoose } from './hg-status';
import { textOf } from './hg-actions-args';
import { activeBookmark, bookmarks, clearChoice, hg, isAncestor, logLines, mergeParent, nodeById, nodesOf, onFiles, parentsOf, statusOf, wdirNode } from './hg-actions-repo';
import type { Bookmark, HgAction, HgCtx } from './hg-actions-repo';

const STRIP = '--config=extensions.strip=';
const RESET_MODES = new Set(['soft', 'mixed', 'hard']);
const UNCOMMITTED_RESET_MODES = new Set(['mixed', 'hard']);

/** The reset mode of the dialog, mixed when it says none. */
function modeOf(value: unknown, allowed: ReadonlySet<string>): string {
  const mode = value === undefined ? 'mixed' : textOf(value);
  if (!allowed.has(mode)) throw new Error(`Invalid reset mode '${mode}'`);
  return mode;
}

/** The roots of what only the current line holds above `target`. */
async function onlyOnCurrentLine(ctx: HgCtx, target: string, current: Bookmark | null): Promise<string[]> {
  const others = (await bookmarks(ctx)).filter((mark) => mark.name !== current?.name).map((mark) => `::${mark.node}`);
  const kept = ['::(heads(all()) - .)', '::tag()', ...others].join(' + ');
  return nodesOf(ctx, `roots(only(., ${target}) - (${kept}))`);
}

/** Move the working directory's parent to `target`, leaving every file as it is (git's soft and mixed). */
async function moveKeepingFiles(ctx: HgCtx, target: string, soft: boolean): Promise<void> {
  const changes = await statusOf(ctx, [`--rev=${target}`, '--added', '--removed']);
  const committed = await statusOf(ctx, [`--rev=${target}`, '--rev=.', '--modified', '--added', '--removed']);
  await hg(ctx, ['debugsetparents', target]);
  await hg(ctx, ['debugrebuilddirstate', `--rev=${target}`]);
  if (!soft) return;
  // What was staged stays staged: added and removed again, and chosen for the next commit.
  await onFiles(
    ctx,
    ['add'],
    changes.filter((entry) => entry.letter === 'A').map((entry) => entry.path),
  );
  await onFiles(
    ctx,
    ['forget'],
    changes.filter((entry) => entry.letter === 'R').map((entry) => entry.path),
  );
  hgChoose(
    ctx.dir,
    committed.map((entry) => entry.path),
    true,
  );
}

/** `git reset --<mode> <target>`: the current line, and its bookmark, now end at `target`. */
async function moveBack(ctx: HgCtx, target: string, mode: string): Promise<void> {
  if (mode !== 'hard' && (await mergeParent(ctx))) {
    throw new Error('Mercurial cannot keep the files of an uncommitted merge while moving back: commit or discard it first.');
  }
  const current = await activeBookmark(ctx);
  const dropped = await onlyOnCurrentLine(ctx, target, current);
  if (mode === 'hard') await hg(ctx, ['update', '--clean', `--rev=${target}`]);
  else await moveKeepingFiles(ctx, target, mode === 'soft');
  if (current) await hg(ctx, ['bookmark', '--force', '--', current.name]);
  if (dropped.length) await hg(ctx, ['strip', STRIP, ...dropped.map((node) => `--rev=${node}`)]);
  if (mode !== 'soft') clearChoice(ctx);
}

/** Dropping the checked-out commit: git's `reset --hard` to its parent, but never over uncommitted changes. */
async function dropTip(ctx: HgCtx, node: string): Promise<string> {
  const parents = await parentsOf(ctx, node);
  const [parent] = parents;
  if (parents.length !== 1 || !parent) throw new Error('A root commit or a merge commit cannot be dropped this way');
  if ((await statusOf(ctx, ['--modified', '--added', '--removed', '--deleted'])).length) {
    throw new Error('Nothing was dropped: there are uncommitted changes, which dropping this commit would discard.');
  }
  await moveBack(ctx, parent, 'hard');
  return parent;
}

/** A rebase moves every commit on top of the dropped one: nothing else may hang there. */
async function assertAlone(ctx: HgCtx, node: string): Promise<void> {
  if ((await nodesOf(ctx, `descendants(${node}) - ::.`)).length) {
    throw new Error('This commit cannot be dropped — other branches are built on it');
  }
  const current = (await activeBookmark(ctx))?.name;
  const marks = (await bookmarks(ctx)).filter((mark) => mark.name !== current);
  const above = new Set(await nodesOf(ctx, `${node}::`));
  const tags = (await logLines(ctx, `${node}:: and tag()`, '{join(tags, "\\n")}')).filter((tag) => tag !== 'tip');
  const pinned = [...marks.filter((mark) => above.has(mark.node)).map((mark) => mark.name), ...tags];
  if (pinned.length) throw new Error(`This commit cannot be dropped — '${pinned[0]}' points at it or above it`);
}

/** Dropping a commit inside the current line: what is on top of it moves to its parent, then it is stripped. */
async function dropInside(ctx: HgCtx, node: string): Promise<void> {
  const children = await nodesOf(ctx, `children(${node})`);
  const [child] = children;
  if (children.length !== 1 || !child || (await parentsOf(ctx, child)).length !== 1) {
    throw new Error('This commit cannot be dropped — it does not have exactly one non-merge child');
  }
  const [parent] = await parentsOf(ctx, node);
  if (!parent) throw new Error('A root commit cannot be dropped this way');
  if (!(await isAncestor(ctx, node, await wdirNode(ctx)))) throw new Error('This commit is not on the current branch');
  await assertAlone(ctx, node);
  await hg(ctx, ['rebase', '--config=extensions.rebase=', '--keepbranches', `--source=${child}`, `--dest=${parent}`]);
  await hg(ctx, ['strip', STRIP, `--rev=${node}`]);
}

const dropCommit: HgAction = async (ctx, params) => {
  const node = await nodeById(ctx, params.commit);
  if (node === (await wdirNode(ctx))) return { commit: params.commit, mode: 'tip', resetTo: await dropTip(ctx, node) };
  await dropInside(ctx, node);
  return { commit: params.commit, mode: 'rebase' };
};

const resetToCommit: HgAction = async (ctx, params) => {
  const mode = modeOf(params.mode, RESET_MODES);
  await moveBack(ctx, await nodeById(ctx, params.commit), mode);
  return { commit: params.commit, mode };
};

const resetUncommitted: HgAction = async (ctx, params) => {
  const mode = modeOf(params.mode, UNCOMMITTED_RESET_MODES);
  if (mode === 'hard') {
    // Updated to by its name, the active bookmark stays active.
    const active = await activeBookmark(ctx);
    const rev = active && active.node === (await wdirNode(ctx)) ? active.name : '.';
    await hg(ctx, ['update', '--clean', `--rev=${rev}`]);
  }
  clearChoice(ctx);
  return { mode };
};

/** Whether a file belongs to a repository of its own inside this one (a Git folder beside .hg included). */
function inOtherRepository(dir: string, file: string): boolean {
  const parts = file.split('/');
  if (parts.includes('.git')) return true;
  return parts.slice(1).some((_, i) => fs.existsSync(path.join(dir, ...parts.slice(0, i + 1), '.git')));
}

/** The folders that hold a tracked file, the root ('.') among them. */
async function trackedFolders(ctx: HgCtx): Promise<Set<string>> {
  const out = await hg(ctx, ['files', '--template={path}\\0'], { raw: true, allowExitCodes: [1] });
  const folders = new Set(['.']);
  for (const file of out.split('\0').filter(Boolean)) {
    for (let at = path.posix.dirname(toGitPath(file)); at !== '.'; at = path.posix.dirname(at)) folders.add(at);
  }
  return folders;
}

/** Remove the folders the clean left empty. */
function removeEmptied(dir: string, files: readonly string[]): void {
  for (const file of files) {
    for (let at = path.posix.dirname(file); at !== '.'; at = path.posix.dirname(at)) {
      try {
        fs.rmdirSync(path.join(dir, at));
      } catch {
        break;
      }
    }
  }
}

// As `git clean -f`: untracked, not ignored files, and without removeDirectories none in a wholly new folder.
const cleanUntracked: HgAction = async (ctx, params) => {
  const folders = params.removeDirectories === true ? null : await trackedFolders(ctx);
  const unknown = (await statusOf(ctx, ['--unknown'])).map((entry) => toGitPath(entry.path));
  const files = unknown.filter((file) => !inOtherRepository(ctx.dir, file) && (!folders || folders.has(path.posix.dirname(file))));
  await onFiles(ctx, ['purge', '--config=extensions.purge=', '--files'], files);
  if (!folders) removeEmptied(ctx.dir, files);
  return {};
};

export const RESET_ACTIONS: Readonly<Record<string, HgAction>> = { dropCommit, resetToCommit, resetUncommitted, cleanUntracked };
