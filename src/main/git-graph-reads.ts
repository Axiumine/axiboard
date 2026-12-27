// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's reads: a page of the graph, a commit, a comparison, a file at a revision, the user, the remotes and
// a tag.

import { buildRevspec, namedRefs, selectedRefs } from './git-graph-selection';
import { buildUncommitted } from './git-graph-uncommitted';
import type { GraphChangedFile, GraphUncommitted } from './git-graph-uncommitted';
import { readWorkingFile } from './git-graph-working-file';
import { untrackedLineCounts } from './git-untracked-stats';
import { messageOf } from '../common/unknown-values';
import path from 'path';
import { assertHash, assertRev, graph } from './git-graph-state';
import type { GraphCommit, GraphOptions, GraphRefs, GraphStash } from './git-graph-types';

const EMPTY_TREE_HASH = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git's well-known empty-tree constant

/** Path-traversal containment for a repo-relative file path touching the real worktree. */
function safeRelative(dir: string, relPath: unknown, label = 'path'): { absolute: string; relative: string } {
  if (typeof relPath !== 'string' || !relPath) throw new Error(`${label} is required`);
  const normalized = relPath.replace(/\\/g, '/');
  const absolute = path.resolve(dir, normalized);
  const relative = path.relative(dir, absolute);
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error(`${label} is outside the repository`);
  }
  return { absolute, relative: relative.split(path.sep).join('/') };
}

// --- Read endpoints ---

/** Current HEAD commit hash, or null on an unborn HEAD. Works whether HEAD is attached or detached. */
async function currentHeadHash(dir: string): Promise<string | null> {
  try {
    return await graph.git.run(['--no-optional-locks', 'rev-parse', 'HEAD'], dir);
  } catch {
    return null;
  }
}

/** A repository's refs, and the ones the graph's options select. Load More keeps the refs the window has: they are read only for a selection by name. */
async function readRefs(dir: string, opts: GraphOptions): Promise<{ known: GraphRefs | null; selected: GraphRefs }> {
  const named = namedRefs(opts).map((name) => assertRev(name, 'branch or tag'));
  const known = !opts.refsUnchanged || named.length ? await graph.git.forEachRef(dir) : null;
  return { known, selected: selectedRefs(known, opts) };
}

/** The page of commits the options ask for, and their order. */
function pageOf(opts: GraphOptions): { limit: number; skip: number; order: string } {
  return {
    limit: Math.max(1, Math.min(5000, Number(opts.limit) || 300)),
    skip: Math.max(0, Number(opts.skip) || 0),
    order: opts.order === 'author-date' || opts.order === 'topo' ? opts.order : 'date',
  };
}

/** Marks the commits of a page, and answers the refs that go back to the window (none when it keeps the ones it has). */
function labelCommits(commits: GraphCommit[], opts: GraphOptions, read: Awaited<ReturnType<typeof readRefs>>, headHash: string | null): GraphRefs | null {
  if (opts.refsUnchanged) {
    markHead(commits, headHash);
    return null;
  }
  const refs = read.known;
  // The refs go back whole (the dropdown lists them all) but for the tags
  // while "Show Tags" is off; the commits are labelled with the selected ones.
  if (refs && opts.showTags === false) refs.tags = [];
  applyRefsToCommits(commits, refs && read.selected, headHash);
  return refs;
}

async function readStashes(dir: string, opts: GraphOptions): Promise<GraphStash[]> {
  if (opts.showStashes === false) return [];
  try {
    return await graph.git.stashList(dir);
  } catch (err) {
    graph.log.info?.('[git-graph] stashList failed', messageOf(err));
    return [];
  }
}

async function readUncommitted(dir: string, opts: GraphOptions): Promise<GraphUncommitted | null> {
  if (opts.showUncommittedChanges === false) return null;
  try {
    return await buildUncommitted(graph.git, dir);
  } catch (err) {
    graph.log.info?.('[git-graph] uncommitted diff failed', messageOf(err));
    return null;
  }
}

/**
 * getProjectGitGraph — assembles commits+refs+stashes+uncommitted, paged.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function getProjectGitGraph(dir: string, opts: GraphOptions = {}) {
  const { limit, skip, order } = pageOf(opts);
  const read = await readRefs(dir, opts);
  const revspec = buildRevspec(opts, read.selected);
  const [raw, headHash] = await Promise.all([revspec ? graph.git.logWithParents(dir, { revspec, order, skip, limit: limit + 1 }) : [], currentHeadHash(dir)]);
  const hasMore = raw.length > limit;
  const commits = raw.slice(0, limit);
  const refs = labelCommits(commits, opts, read, headHash);
  const stashes = await readStashes(dir, opts);
  const uncommitted = await readUncommitted(dir, opts);

  // `commits` here is real commits only — see the note above
  // synthesizeStashPseudoCommit for why the stash/uncommitted rows aren't
  // merged into it at this layer.
  return { ok: true, commits, refs, stashes, uncommitted, hasMore };
}

function markHead(commits: GraphCommit[], headHash: string | null): void {
  if (!headHash) return;
  const c = commits.find((item) => item.hash === headHash);
  if (c) c.isHead = true;
}

/** The refs a commit is labelled with, made when it has none yet. */
function refsOf(commit: GraphCommit): NonNullable<GraphCommit['refs']> {
  commit.refs = commit.refs || { heads: [], remotes: [], tags: [] };
  return commit.refs;
}

// forEachRef (git.js) reports `isHead` per local-branch entry, but that
// only tells us *which branch* is checked out, not the commit HEAD actually
// points at while detached — so commit-level isHead is always derived from
// the separately rev-parsed headHash, never from refs.heads[].isHead.
function applyRefsToCommits(commits: GraphCommit[], refs: GraphRefs | null, headHash: string | null): void {
  if (!refs) return;
  const byHash = new Map(commits.map((c) => [c.hash, c]));
  for (const head of refs.heads) {
    const c = byHash.get(head.hash);
    if (c) refsOf(c).heads.push(head.name);
  }
  for (const remote of refs.remotes) {
    const c = byHash.get(remote.hash);
    if (c) refsOf(c).remotes.push({ remote: remote.remote, name: remote.name });
  }
  for (const tag of refs.tags) {
    const c = byHash.get(tag.hash);
    if (c) refsOf(c).tags.push(tag.name);
  }
  markHead(commits, headHash);
}

const DIFF = ['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M'];

const KINDS: Partial<Record<string, string>> = { A: 'added', D: 'deleted', R: 'renamed', C: 'renamed', U: 'conflicted' };

/** A field of git's NUL-separated output: empty past the end of a row cut short. */
function field(fields: Partial<Record<number, string>>, i: number): string {
  const { [i]: value = '' } = fields;
  return value;
}

const fieldsOfOutput = (raw: string): string[] => raw.split('\0').filter(Boolean);

/** The files of `--name-status -z`, by path, with no lines counted yet. */
function changedFiles(nameStatusRaw: string): Map<string, GraphChangedFile> {
  const statusByPath = new Map<string, GraphChangedFile>();
  const fields = fieldsOfOutput(nameStatusRaw);
  for (let i = 0; i < fields.length; i += 1) {
    const code = field(fields, i);
    if (!/^[AMDRCU]/.test(code)) continue;
    let filePath = field(fields, ++i);
    let oldPath: string | null = null;
    if (/^[RC]/.test(code)) {
      oldPath = filePath;
      filePath = field(fields, ++i);
    }
    statusByPath.set(filePath, { path: filePath, oldPath, status: KINDS[code.charAt(0)] ?? 'modified', insertions: 0, deletions: 0 });
  }
  return statusByPath;
}

const countOf = (count: string | undefined): number => (count === '-' ? 0 : Number(count) || 0);

/** Sets on each file the lines `--numstat -z` counts for it. */
function addCounts(byName: ReadonlyMap<string | undefined, GraphChangedFile>, numstatRaw: string): void {
  const fields: Partial<Record<number, string>> & { length: number } = fieldsOfOutput(numstatRaw);
  for (let i = 0; i < fields.length; i += 1) {
    const parts: Partial<Record<number, string>> = field(fields, i).split('\t');
    const { 0: ins, 1: del, 2: named } = parts;
    let filePath: string | undefined = named;
    if (filePath === undefined) {
      filePath = fields[++i];
    }
    let oldPath: string | undefined;
    if (filePath === '' || filePath === undefined) {
      oldPath = fields[++i];
      filePath = fields[++i];
    }
    const entry = byName.get(filePath) || byName.get(oldPath);
    if (entry) {
      entry.insertions = countOf(ins);
      entry.deletions = countOf(del);
    }
  }
}

/** Adds the untracked files, each with its lines. */
async function addUntracked(dir: string, statusByPath: Map<string, GraphChangedFile>, untrackedRaw: string): Promise<void> {
  const untracked = untrackedRaw.split('\0').filter((filePath) => filePath && !statusByPath.has(filePath));
  const lines = await untrackedLineCounts(dir, untracked);
  for (const filePath of untracked) {
    statusByPath.set(filePath, { path: filePath, oldPath: null, status: 'untracked', insertions: lines.get(filePath) ?? 0, deletions: 0 });
  }
}

async function diffNameStatusAndStat(dir: string, fromRev: unknown, toRevOrNull: unknown): Promise<GraphChangedFile[]> {
  const fromRevision = assertRev(fromRev, 'fromRev');
  const uncommitted = toRevOrNull === null || toRevOrNull === '#uncommitted' || toRevOrNull === undefined;
  const toArgs = uncommitted ? [] : [assertRev(toRevOrNull, 'toRev')];

  // `git diff` never reports a file it has no tracked blob for on either
  // side, so a plain diff against the working tree always omits untracked
  // files — listed here separately and merged in below, the same way
  // buildUncommitted() already does for the Uncommitted Changes row's own
  // file count.
  const [nameStatusRaw, numstatRaw, untrackedRaw] = await Promise.all([
    graph.git.run([...DIFF, '--name-status', '-z', fromRevision, ...toArgs], dir),
    graph.git.run([...DIFF, '--numstat', '-z', fromRevision, ...toArgs], dir),
    uncommitted ? graph.git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'ls-files', '--others', '--exclude-standard', '-z'], dir) : Promise.resolve(''),
  ]);

  const statusByPath = changedFiles(nameStatusRaw);
  addCounts(statusByPath, numstatRaw); // a row cut short names none
  if (uncommitted) await addUntracked(dir, statusByPath, untrackedRaw);
  return [...statusByPath.values()];
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphCommitDetail(dir: string, hash: unknown) {
  const commitHash = assertHash(hash);
  const fields = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%cI', '%s'].join('%x00');
  const raw = await graph.git.run(['--no-optional-locks', 'log', '-1', '--no-color', '--no-show-signature', `--pretty=format:${fields}%x00%b`, commitHash], dir);
  const parts = raw.split('\0');
  const [rawHash, shortHash, parentsRaw, authorName, authorEmail, authorDate, committerName, committerEmail, commitDate, subject] = parts;
  const body = parts.slice(10).join('\0');
  const parents = parentsRaw ? parentsRaw.split(' ').filter(Boolean) : [];
  const fromRev = parents[0] || EMPTY_TREE_HASH;
  const files = await diffNameStatusAndStat(dir, fromRev, rawHash);
  return {
    ok: true,
    commit: {
      hash: rawHash,
      shortHash,
      parents,
      authorName,
      authorEmail,
      authorDate,
      committerName,
      committerEmail,
      commitDate,
      subject,
      body,
      isHead: false,
      refs: { heads: [], remotes: [], tags: [] },
    },
    files,
  };
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphCompareDetail(dir: string, fromHash: unknown, toHash?: unknown) {
  assertHash(fromHash);
  if (toHash !== null && toHash !== undefined) assertHash(toHash);
  const files = await diffNameStatusAndStat(dir, fromHash, toHash ?? null);
  return { ok: true, files };
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphFileAtRevision(dir: string, rev: unknown, relPath: unknown) {
  const revision = assertRev(rev, 'rev');
  const { relative } = safeRelative(dir, relPath, 'path');
  const content = await graph.git.blobAtRevision(dir, revision, relative);
  return { ok: true, content };
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphFileDiffBetween(dir: string, fromRev: unknown, toRevOrNull: unknown, relPath: unknown) {
  const fromRevision = assertRev(fromRev, 'fromRev');
  const { relative, absolute } = safeRelative(dir, relPath, 'path');
  let oldContent: string;
  try {
    oldContent = await graph.git.blobAtRevision(dir, fromRevision, relative);
  } catch {
    oldContent = '';
  }

  let newContent: string;
  if (toRevOrNull === null || toRevOrNull === undefined) {
    const working = await readWorkingFile(absolute);
    if ('error' in working) return { ok: false, error: working.error };
    newContent = working.content;
  } else {
    const toRevision = assertRev(toRevOrNull, 'toRev');
    try {
      newContent = await graph.git.blobAtRevision(dir, toRevision, relative);
    } catch {
      newContent = '';
    }
  }
  return { ok: true, oldContent, newContent };
}

// --- User Details — local vs global git identity, read-only here;
// the write path is setUserDetails in git-actions.js. ---

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphUserDetails(dir: string) {
  return { ok: true, details: await graph.git.userDetails(dir) };
}

// --- Remotes / tags ---

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphRemotes(dir: string) {
  return { ok: true, remotes: await graph.git.remoteList(dir) };
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function getGitGraphTagDetails(dir: string, tagName: unknown) {
  const tag = assertRev(tagName, 'tagName');
  const format = ['%(objectname)', '%(*objectname)', '%(taggername)', '%(taggeremail:trim)', '%(taggerdate:iso-strict)', '%(contents)'].join('%00');
  const raw = await graph.git.run(['--no-optional-locks', 'for-each-ref', `refs/tags/${tag}`, `--format=${format}`], dir);
  if (!raw) throw new Error(`Tag not found: ${tag}`);
  const [objectHash, dereferenced, tagger, email, date, ...rest] = raw.split('\0');
  const message = rest.join('\0');
  const commitHash = dereferenced || objectHash;
  return {
    ok: true,
    tag: { name: tag, tagger: tagger || null, email: email || null, date: date || null, message: message || '', objectHash, commitHash },
  };
}
