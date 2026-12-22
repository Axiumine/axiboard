// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-repo.ts — how a Mercurial action (hg-actions.ts) calls hg and reads the repository it acts on.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { runHg, revsetName } from './hg-exec';
import type { HgOptions } from './hg-exec';
import { hgChosen, hgChoose, parseStatus } from './hg-status';
import { hashArg, remoteArg } from './hg-actions-args';
import type { Params } from './hg-actions-args';

/** What every action is given: the repository, the signal of its cancel and time limit, the progress sink. */
export interface HgCtx {
  dir: string;
  signal: AbortSignal;
  onProgress: ((line: string) => void) | undefined;
}

export type HgAction = (ctx: HgCtx, params: Params) => Promise<object>;

export interface Bookmark { name: string; node: string; active: boolean }
export interface Tag { name: string; node: string; local: boolean }

/** No node: the null revision (all zeros) or Mercurial's stand-in for the working directory (all f). */
const NO_NODE_RE = /^(0+|f+)$/;

/** Run hg in the repository. An aborted action starts nothing more; a message is never asked from an editor. */
export function hg(ctx: HgCtx, args: readonly string[], options: HgOptions = {}): Promise<string> {
  ctx.signal.throwIfAborted();
  return runHg(['--config=ui.editor=false', ...args], ctx.dir, { signal: ctx.signal, ...options });
}

/** The NUL-separated fields hg printed with a template. */
async function fields(ctx: HgCtx, args: readonly string[]): Promise<string[]> {
  return (await hg(ctx, args, { raw: true })).split('\0').slice(0, -1);
}

function groups(list: readonly string[], size: number): string[][] {
  return Array.from({ length: list.length / size }, (_, i) => list.slice(i * size, (i + 1) * size));
}

export async function logLines(ctx: HgCtx, revset: string, template: string): Promise<string[]> {
  const out = await hg(ctx, ['log', `--rev=${revset}`, `--template=${template}\n`]);
  return out.split('\n').filter(Boolean);
}

export const nodesOf = (ctx: HgCtx, revset: string): Promise<string[]> => logLines(ctx, revset, '{node}');

/** The first parent of the working directory: all zeros in an empty repository. */
export async function wdirNode(ctx: HgCtx): Promise<string> {
  const [node = ''] = await nodesOf(ctx, '.');
  return node;
}

/** The second parent of the working directory: set while a merge is not committed. */
export async function mergeParent(ctx: HgCtx): Promise<string | null> {
  return (await nodesOf(ctx, 'p2()'))[0] ?? null;
}

/** The full node of a hash of the page. Through id(), so a bookmark that looks like a hash is never taken. */
export async function nodeById(ctx: HgCtx, value: unknown): Promise<string> {
  const hash = hashArg(value);
  const [node] = await nodesOf(ctx, `id("${hash}")`);
  if (!node || NO_NODE_RE.test(node)) throw new Error(`unknown revision '${hash}'`);
  return node;
}

/** The parents of a commit, first then second (a revset would give them in the repository's order). */
export async function parentsOf(ctx: HgCtx, node: string): Promise<string[]> {
  const [line = ''] = await logLines(ctx, node, '{p1node} {p2node}');
  return line.split(' ').filter((parent) => !NO_NODE_RE.test(parent));
}

export async function isAncestor(ctx: HgCtx, ancestor: string, of: string): Promise<boolean> {
  return (await nodesOf(ctx, `id("${ancestor}") and ::id("${of}")`)).length > 0;
}

export async function bookmarks(ctx: HgCtx): Promise<Bookmark[]> {
  const list = await fields(ctx, ['bookmarks', '--template={bookmark}\\0{node}\\0{if(active,"1")}\\0']);
  return groups(list, 3).map(([name = '', node = '', active = '']) => ({ name, node, active: active === '1' }));
}

export async function bookmarkNamed(ctx: HgCtx, name: string): Promise<Bookmark | null> {
  return (await bookmarks(ctx)).find((mark) => mark.name === name) ?? null;
}

export async function activeBookmark(ctx: HgCtx): Promise<Bookmark | null> {
  return (await bookmarks(ctx)).find((mark) => mark.active) ?? null;
}

export const workingBranch = (ctx: HgCtx): Promise<string> => hg(ctx, ['branch']);

/** What the History calls the checked-out branch: the active bookmark, else the named branch. */
export async function currentName(ctx: HgCtx): Promise<string> {
  return (await activeBookmark(ctx))?.name ?? workingBranch(ctx);
}

export async function isNamedBranch(ctx: HgCtx, name: string): Promise<boolean> {
  return (await fields(ctx, ['branches', '--closed', '--template={branch}\\0'])).includes(name);
}

export async function branchExists(ctx: HgCtx, name: string): Promise<boolean> {
  return (await bookmarkNamed(ctx, name)) !== null || isNamedBranch(ctx, name);
}

/** Where `hg update <branch>` goes: the newest open head of the named branch, else its newest commit. */
export async function namedHead(ctx: HgCtx, name: string): Promise<string> {
  const branch = `branch(${revsetName(name)})`;
  const [node = ''] = await nodesOf(ctx, `first(max(head() and ${branch} and not closed()) + max(${branch}))`);
  return node;
}

export async function tagNamed(ctx: HgCtx, name: string): Promise<Tag | null> {
  const list = await fields(ctx, ['tags', '--template={tag}\\0{node}\\0{type}\\0']);
  const found = groups(list, 3).find(([tag]) => tag === name && tag !== 'tip');
  if (!found) return null;
  const [, node = '', type = ''] = found;
  return { name, node, local: type === 'local' };
}

export const remoteNames = (ctx: HgCtx): Promise<string[]> => fields(ctx, ['paths', '--template={name}\\0']);

/** A remote of the page: a configured path, so hg never takes the name for a folder to push into. */
export async function requireRemote(ctx: HgCtx, value: unknown): Promise<string> {
  const name = remoteArg(value);
  if (!(await remoteNames(ctx)).includes(name)) throw new Error(`No such remote: '${name}'`);
  return name;
}

/** `hg update` that loses nothing: it refuses a changed working directory, unless the files stay as they are. */
export async function updateTo(ctx: HgCtx, node: string, rev: string = node): Promise<void> {
  const keep = node === (await wdirNode(ctx)) ? '--config=commands.update.check=noconflict' : '--check';
  await hg(ctx, ['update', keep, `--rev=${rev}`]);
}

/** A fast-forward: the working directory, and the active bookmark with it, move to a descendant. */
export async function advanceTo(ctx: HgCtx, node: string): Promise<void> {
  const active = await activeBookmark(ctx);
  await hg(ctx, ['update', '--config=commands.update.check=noconflict', `--rev=${node}`]);
  if (active) await hg(ctx, ['bookmark', '--force', '--', active.name]);
}

/** Forget the files chosen for the next commit. */
export function clearChoice(ctx: HgCtx): void {
  hgChoose(ctx.dir, [...hgChosen(ctx.dir)], false);
}

/** `hg status` entries for the given flags. */
export async function statusOf(ctx: HgCtx, flags: readonly string[]): Promise<{ letter: string; path: string; source: string | null }[]> {
  return parseStatus(await hg(ctx, ['status', '--print0', ...flags], { raw: true }));
}

/** Give `use` a pattern naming exactly these files, through a list file: no command line grows too long. */
export async function withFileList<T>(files: readonly string[], use: (pattern: string) => Promise<T>): Promise<T> {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-hg-'));
  try {
    const list = path.join(folder, 'files');
    await fs.promises.writeFile(list, files.map((file) => `path:${file}\0`).join(''));
    return await use(`listfile0:${list}`);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}

/** Run a command on these files; with none, nothing runs (hg would take the whole repository). */
export async function onFiles(ctx: HgCtx, args: readonly string[], files: readonly string[]): Promise<void> {
  if (files.length) await withFileList(files, (list) => hg(ctx, [...args, '--', list]));
}
