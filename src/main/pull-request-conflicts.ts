// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (GitLab: merge request). Neither GitHub nor GitLab says over its API where they
// are, so git merges the two branches in memory (`git merge-tree`, Git 2.38 or newer): their commits are fetched from
// the remote, and the working tree, the index and the branches are left as they are. The two refs the fetch writes,
// under refs/axiboard/, are removed as soon as their hashes are read. Read only when the user asks.

import { randomUUID } from 'crypto';

import { run, runRaw } from './git-exec';
import { remoteList } from './git-reads';
import { targetFor as gitlabTarget } from './gitlab/mr-target';
import { conflictBlocks, parseMergeTree, type MergedTree } from './pull-conflict-parse';
import * as pr from './pull-requests';
import type { ConflictFile, ConflictsAnswer } from '../common/pull-conflicts';
import { fieldsIn, messageOf } from '../common/unknown-values';

/** The most files whose conflicts are read. */
export const MAX_FILES = 100;
/** The largest merged file that is read. */
export const MAX_FILE_BYTES = 1024 * 1024;

const OLD_GIT = /usage: git merge-tree|unknown (option|rev)|--write-tree/;

interface Request {
  forge: 'github' | 'gitlab';
  number: number;
  base: string;
  /** What git fetches from: a remote's name, or an address. */
  source: string;
}

interface Commits {
  base: string;
  head: string;
}

type Failure = { error: string; code?: string };

/**
 * The remote itself, or, when `gh repo set-default` names another repository than the ones of the remotes, that
 * repository at the address of the remote.
 */
export function sourceOf(target: { remote: string; owner: string; repo: string; remotes: { name: string; slug: string }[] }, url: string | null | undefined): string {
  const slug = `${target.owner}/${target.repo}`;
  const own = target.remotes.find((remote) => remote.name === target.remote && remote.slug === slug) ?? target.remotes.find((remote) => remote.slug === slug);
  if (own) return own.name;
  return url ? withSlug(url, slug) : target.remote;
}

/** `url` with `slug` in place of its owner and repository: `git@host:owner/repo.git` or `https://host/owner/repo`. */
function withSlug(url: string, slug: string): string {
  const bare = url.endsWith('/') ? url.slice(0, -1) : url;
  const repo = bare.lastIndexOf('/');
  const owner = Math.max(bare.lastIndexOf('/', repo - 1), bare.lastIndexOf(':', repo - 1));
  return `${bare.slice(0, owner + 1)}${slug}.git`;
}

async function githubSource(dir: string, remote: string | null): Promise<{ source: string } | { failure: Failure }> {
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return { failure };
  const url = (await remoteList(dir)).find((entry) => entry.name === target.remote)?.url;
  return { source: sourceOf(target, url) };
}

async function sourceFor(dir: string, forge: Request['forge'], remote: string | null): Promise<{ source: string } | { failure: Failure }> {
  if (forge === 'github') return githubSource(dir, remote);
  const { target, failure } = await gitlabTarget(dir, remote);
  return failure ? { failure } : { source: target.remote };
}

async function isBranchName(dir: string, name: string): Promise<boolean> {
  try {
    await run(['check-ref-format', `refs/heads/${name}`], dir);
    return true;
  } catch {
    return false;
  }
}

/** Fetch the two commits, under refs of their own for as long as it takes to read their hashes. */
async function fetched(dir: string, { forge, number, base, source }: Request): Promise<Commits> {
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
interface Merge {
  merged: MergedTree;
  commits: Commits;
  branch: string;
}

/** The merged file in the tree of the merge, or why it is not shown. */
async function fileOf(dir: string, { merged, commits, branch }: Merge, path: string): Promise<ConflictFile> {
  const words = merged.messages.filter((message) => message.paths.includes(path)).map((message) => message.words.replaceAll(commits.base, branch).replaceAll(commits.head, 'this branch'));
  const file: ConflictFile = { path, messages: words, blocks: [] };
  const blob = `${merged.tree}:${path}`;
  let text: string;
  try {
    if (Number(await run(['cat-file', '-s', blob], dir)) > MAX_FILE_BYTES) return { ...file, note: 'too-large' };
    text = await runRaw(['cat-file', 'blob', blob], dir);
  } catch {
    // Not a file of the merge: a submodule, or a path that only one side kept under another name.
    return { ...file, note: 'no-text' };
  }
  if (text.includes('\0')) return { ...file, note: 'binary' };
  const { blocks, cut } = conflictBlocks(text, commits.base, commits.head);
  if (!blocks.length && !cut) return { ...file, note: 'no-text' };
  return { ...file, blocks, cut };
}

async function read(dir: string, request: Request): Promise<ConflictsAnswer> {
  const commits = await fetched(dir, request);
  // git ends with 1 when the merge has conflicts.
  const merged = parseMergeTree(await runRaw(['merge-tree', '--write-tree', '-z', '--name-only', '--messages', commits.base, commits.head], dir, { allowExitCodes: [1] }));
  const files: ConflictFile[] = [];
  for (const path of merged.paths.slice(0, MAX_FILES)) files.push(await fileOf(dir, { merged, commits, branch: request.base }, path));
  return { ok: true, files, more: merged.paths.length - files.length };
}

function failureOf(err: unknown): Failure {
  const message = messageOf(err);
  if (OLD_GIT.test(message)) return { error: 'Showing conflicts needs Git 2.38 or newer.', code: 'old-git' };
  return { error: message, code: 'git-failed' };
}

/** What the page of a pull request or merge request asks for: { forge, remote, number, base }. */
export async function conflicts(dir: string, options: unknown): Promise<ConflictsAnswer> {
  const opts = fieldsIn(options);
  const number = pr.validNumber(opts.number);
  const base = typeof opts.base === 'string' ? opts.base : '';
  if (!number || !base || !(await isBranchName(dir, base))) return { error: 'Not a pull request and its branch', code: 'bad-request' };
  const forge = opts.forge === 'gitlab' ? 'gitlab' : 'github';
  const remote = typeof opts.remote === 'string' && opts.remote ? opts.remote : null;
  try {
    const found = await sourceFor(dir, forge, remote);
    if ('failure' in found) return found.failure;
    return await read(dir, { forge, number, base, source: found.source });
  } catch (err) {
    return failureOf(err);
  }
}
