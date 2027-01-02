// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (GitLab: merge request). Neither GitHub nor GitLab says over its API where they
// are, so git merges the two branches in memory (`git merge-tree`, Git 2.38 or newer): their commits are fetched from
// the remote, and the working tree, the index and the branches are left as they are. The two refs the fetch writes,
// under refs/axiboard/, are removed as soon as their hashes are read. Read only when the user asks. Resolving them is
// in pull-conflict-resolve.ts.

import { isUtf8 } from 'buffer';
import { randomUUID } from 'crypto';

import { run, runRaw } from './git-exec';
import { remoteList } from './git-reads';
import { targetFor as gitlabTarget } from './gitlab/mr-target';
import { conflictBlocks, parseMergeTree, parseStages, type MergedTree, type Sides } from './pull-conflict-parse';
import { present } from '../common/present';
import * as pr from './pull-requests';
import type { ConflictBlock, ConflictCommits, ConflictFile, ConflictsAnswer } from '../common/pull-conflicts';
import { fieldsIn, messageOf } from '../common/unknown-values';

/** The most files whose conflicts are read. */
export const MAX_FILES = 100;
/** The largest merged file that is read. */
export const MAX_FILE_BYTES = 1024 * 1024;

const OLD_GIT = /usage: git merge-tree|unknown (option|rev)|--write-tree/;

export interface Request {
  forge: 'github' | 'gitlab';
  number: number;
  base: string;
  /** The remote the user picked, if one. */
  remote: string | null;
  /** What git fetches from: a remote's name, or an address. */
  source: string;
}

export type Failure = { error: string; code?: string };

/** A repository's remotes, and the one in use. */
interface Remotes {
  remote: string;
  remotes: { name: string; slug: string }[];
}

/** `url` with `slug` in place of `current`: `git@host:owner/repo.git` or `https://host/owner/repo`; null when it is not there. */
function withSlug(url: string, current: string, slug: string): string | null {
  const trimmed = url.endsWith('/') ? url.slice(0, -1) : url;
  const bare = trimmed.endsWith('.git') ? trimmed.slice(0, -4) : trimmed;
  return bare.toLowerCase().endsWith(current.toLowerCase()) ? `${bare.slice(0, -current.length)}${slug}.git` : null;
}

/**
 * Where the repository `slug` is for git: a remote that names it, else its address, written like the one of the remote
 * in use (`url`). Null when neither is known.
 */
export function sourceOf(target: Remotes, slug: string, url: string | null | undefined): string | null {
  const named = target.remotes.filter((remote) => remote.slug.toLowerCase() === slug.toLowerCase());
  const own = [...named.filter((remote) => remote.name === target.remote), ...named].at(0);
  if (own) return own.name;
  const current = target.remotes.find((remote) => remote.name === target.remote);
  return url && current ? withSlug(url, current.slug, slug) : null;
}

/** The address of a remote. */
export async function urlOf(dir: string, name: string): Promise<string | null | undefined> {
  return (await remoteList(dir)).find((entry) => entry.name === name)?.url;
}

async function githubSource(dir: string, remote: string | null): Promise<{ source: string } | { failure: Failure }> {
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return { failure };
  // `gh repo set-default` may name another repository than the ones of the remotes.
  const found = sourceOf(target, `${target.owner}/${target.repo}`, await urlOf(dir, target.remote));
  return { source: found ?? target.remote };
}

async function sourceFor(dir: string, forge: Request['forge'], remote: string | null): Promise<{ source: string } | { failure: Failure }> {
  if (forge === 'github') return githubSource(dir, remote);
  const { target, failure } = await gitlabTarget(dir, remote);
  return failure ? { failure } : { source: target.remote };
}

export async function isBranchName(dir: string, name: string): Promise<boolean> {
  try {
    await run(['check-ref-format', `refs/heads/${name}`], dir);
    return true;
  } catch {
    return false;
  }
}

/** Fetch the two commits, under refs of their own for as long as it takes to read their hashes. */
async function fetched(dir: string, { forge, number, base, source }: Request): Promise<ConflictCommits> {
  const ref = `refs/axiboard/conflicts/${randomUUID()}`;
  const head = forge === 'github' ? `refs/pull/${number}/head` : `refs/merge-requests/${number}/head`;
  try {
    await run(['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', '--', source, `+${head}:${ref}/head`, `+refs/heads/${base}:${ref}/base`], dir);
    return { base: await run(['rev-parse', '--verify', `${ref}/base`], dir), head: await run(['rev-parse', '--verify', `${ref}/head`], dir) };
  } finally {
    await Promise.all(['base', 'head'].map((side) => run(['update-ref', '-d', `${ref}/${side}`], dir).catch(() => '')));
  }
}

/** A merge git made in memory: what it wrote, the commits it merged and the name of the target branch. */
export interface Merge {
  merged: MergedTree;
  /** What each side has of the conflicting paths. */
  stages: ReadonlyMap<string, Sides>;
  commits: ConflictCommits;
  branch: string;
}

/** What each side has of a conflicting path. */
export const sidesOf = ({ stages }: Merge, path: string): Sides => present(stages.get(path), path);

/** The entry of a path in a tree (or a commit's), or null when it has none. */
export async function entryOf(dir: string, tree: string, path: string): Promise<{ mode: string; sha: string } | null> {
  const output = await run(['--literal-pathspecs', 'ls-tree', '-z', tree, '--', path], dir);
  // `mode type sha\tpath`, or nothing.
  const [mode, , sha] = output.split('\t', 1).join('').split(' ');
  return mode && sha ? { mode, sha } : null;
}

// The conflicts a person can settle by taking lines or a side's file.
const BY_HAND = new Set(['CONFLICT (contents)', 'CONFLICT (binary)', 'CONFLICT (modify/delete)']);

/** Whether every conflict git names on a path is one of those, and about that path alone. */
export function byHand({ merged }: Merge, path: string): boolean {
  const about = merged.messages.filter((message) => message.paths.includes(path));
  return about.length > 0 && about.every((message) => BY_HAND.has(message.kind) && message.paths.length === 1);
}

/**
 * Why no text can be typed over the conflicts of a file, or '': typed text would not give its bytes back. A carriage
 * return inside a line is a line break to every text box.
 */
function noTyping(bytes: Buffer, blocks: readonly ConflictBlock[]): string {
  if (!isUtf8(bytes)) return 'This file is not UTF-8 text: take a side of each conflict, as no text can be typed over its lines.';
  const loneReturn = blocks.some(({ ours, theirs }) => [...ours, ...theirs].some((line) => line.includes('\r')));
  return loneReturn ? 'A line of this file holds a carriage return, which a text box would turn into a new line: take a side of each conflict.' : '';
}

/** The merged file in the tree of the merge, or why it is not shown. */
async function contentOf(dir: string, { merged, commits, branch }: Merge, path: string): Promise<ConflictFile> {
  const words = merged.messages.filter((message) => message.paths.includes(path)).map((message) => message.words.replaceAll(commits.base, branch).replaceAll(commits.head, 'this branch'));
  const file: ConflictFile = { path, messages: words, blocks: [] };
  const blob = `${merged.tree}:${path}`;
  let bytes: Buffer;
  try {
    if (Number(await run(['cat-file', '-s', blob], dir)) > MAX_FILE_BYTES) return { ...file, note: 'too-large' };
    bytes = Buffer.from(await runRaw(['cat-file', 'blob', blob], dir, { encoding: 'latin1' }), 'latin1');
  } catch {
    // Not a file of the merge: a submodule, or a path that only one side kept under another name.
    return { ...file, note: 'no-text' };
  }
  if (bytes.includes(0)) return { ...file, note: 'binary' };
  const { blocks, cut } = conflictBlocks(bytes.toString('utf8'), commits.base, commits.head);
  if (!blocks.length && !cut) return { ...file, note: 'no-text' };
  const why = noTyping(bytes, blocks);
  return { ...file, messages: why ? [...words, why] : words, blocks, cut, editable: !why };
}

/** A conflicting file, with how it can be resolved by hand when it can. */
async function fileOf(dir: string, merge: Merge, path: string): Promise<ConflictFile> {
  const file = await contentOf(dir, merge, path);
  if (!byHand(merge, path)) return file;
  if (!file.note && !file.cut) return { ...file, resolve: 'blocks' };
  const { ours, theirs } = sidesOf(merge, path);
  return { ...file, resolve: 'sides', ...(!ours && { gone: 'ours' }), ...(!theirs && { gone: 'theirs' }) };
}

/** Fetch the two branches and merge them in memory. */
export async function mergeOf(dir: string, request: Request): Promise<Merge> {
  const commits = await fetched(dir, request);
  // git ends with 1 when the merge has conflicts.
  const mergeTree = (...written: string[]): Promise<string> => runRaw(['merge-tree', '--write-tree', '-z', ...written, commits.base, commits.head], dir, { allowExitCodes: [1] });
  const [named, staged] = await Promise.all([mergeTree('--name-only', '--messages'), mergeTree('--no-messages')]);
  return { merged: parseMergeTree(named), stages: parseStages(staged), commits, branch: request.base };
}

async function read(dir: string, request: Request): Promise<ConflictsAnswer> {
  const merge = await mergeOf(dir, request);
  const { paths } = merge.merged;
  const files: ConflictFile[] = [];
  for (const path of paths.slice(0, MAX_FILES)) files.push(await fileOf(dir, merge, path));
  return { ok: true, files, more: paths.length - files.length, commits: merge.commits };
}

export function failureOf(err: unknown): Failure {
  const message = messageOf(err);
  if (OLD_GIT.test(message)) return { error: 'Showing conflicts needs Git 2.38 or newer.', code: 'old-git' };
  return { error: message, code: 'git-failed' };
}

/** The request a page names with { forge, remote, number, base }, and where git fetches it from. */
export async function requestOf(dir: string, options: unknown): Promise<{ request: Request } | { failure: Failure }> {
  const opts = fieldsIn(options);
  const number = pr.validNumber(opts.number);
  const base = typeof opts.base === 'string' ? opts.base : '';
  if (!number || !base || !(await isBranchName(dir, base))) return { failure: { error: 'Not a pull request and its branch', code: 'bad-request' } };
  const forge = opts.forge === 'gitlab' ? 'gitlab' : 'github';
  const remote = typeof opts.remote === 'string' && opts.remote ? opts.remote : null;
  const found = await sourceFor(dir, forge, remote);
  return 'failure' in found ? found : { request: { forge, number, base, remote, source: found.source } };
}

/** What the page of a pull request or merge request asks for: its conflicts. */
export async function conflicts(dir: string, options: unknown): Promise<ConflictsAnswer> {
  try {
    const found = await requestOf(dir, options);
    return 'failure' in found ? found.failure : await read(dir, found.request);
  } catch (err) {
    return failureOf(err);
  }
}
