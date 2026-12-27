// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-log.ts — the commits of the Mercurial History: the page of them the graph asks for, and one in full.

import { readHg } from './hg-exec';
import { NULL_NODE, splitUser } from './hg-graph-rev';
import { ordered, reachable, readDag } from './hg-graph-order';
import type { DagNode } from './hg-graph-order';
import type { GraphCommit, GraphOptions, GraphRefs } from './git-graph-service';

/** How many commits one hg call describes: its command line stays short enough for Windows. */
const CHUNK = 500;
const FIELDS = 'node=node, short=node|short, p1=p1node, p2=p2node, user=author, date=date|rfc3339date, subject=desc|firstline';
const ROW_TEMPLATE = `--template={dict(${FIELDS})|json}\\n`;
const DETAIL_TEMPLATE = `--template={dict(${FIELDS}, desc=desc)|json}\\n`;

interface Row {
  node: string;
  short: string;
  p1: string;
  p2: string;
  user: string;
  date: string;
  subject: string;
  desc?: string;
}

/** hg has one author and one date: they are git's committer too. */
function commitOf(row: Row): GraphCommit {
  const { name, email } = splitUser(row.user);
  return {
    hash: row.node,
    shortHash: row.short,
    parents: [row.p1, row.p2].filter((parent) => parent !== NULL_NODE),
    authorName: name,
    authorEmail: email,
    authorDate: row.date,
    committerName: name,
    committerEmail: email,
    commitDate: row.date,
    subject: row.subject,
  };
}

/**
 * Where the graph starts from: what the Branches dropdown picks (`selected`), or with every branch all the
 * commits. Following first parents, "all" is the heads and what is named, as git starts from its branch tips.
 */
function startsOf(dag: Map<string, DagNode>, opts: GraphOptions, selected: GraphRefs): DagNode[] {
  const named = (refs: ReadonlyArray<{ hash: string }>): DagNode[] => refs.map((ref) => dag.get(ref.hash)).filter((node) => node !== undefined);
  if (Array.isArray(opts.branches)) {
    return named([...selected.heads, ...(Array.isArray(opts.tags) ? selected.tags : [])]);
  }
  if (!opts.firstParentOnly) return [...dag.values()];
  const parents = new Set([...dag.values()].flatMap((node) => node.parents));
  return [...[...dag.values()].filter((node) => !parents.has(node)), ...named([...selected.heads, ...selected.tags])];
}

/** The hashes of the commits `skip` to `skip + take` of the graph, in its order. */
async function pageHashes(root: string, opts: GraphOptions, selected: GraphRefs, page: { skip: number; take: number }): Promise<string[]> {
  const dag = await readDag(root);
  const shown = reachable(startsOf(dag, opts, selected), !!opts.firstParentOnly);
  const order = opts.order === 'topo' ? 'topo' : 'date';
  return ordered(shown, order, page.skip + page.take)
    .slice(page.skip)
    .map((node) => node.hash);
}

/** The commits of `hashes`, in that order. */
async function readCommits(root: string, hashes: readonly string[]): Promise<GraphCommit[]> {
  const found = new Map<string, GraphCommit>();
  for (let at = 0; at < hashes.length; at += CHUNK) {
    const revs = hashes.slice(at, at + CHUNK).map((hash) => `--rev=${hash}`);
    const output = await readHg(['log', ...revs, ROW_TEMPLATE], root);
    for (const line of output.split('\n').filter(Boolean)) {
      const commit = commitOf(JSON.parse(line) as Row);
      found.set(commit.hash, commit);
    }
  }
  return hashes.map((hash) => found.get(hash)).filter((commit) => commit !== undefined);
}

/** One commit with its message's body. `where` are the options that reach a shelved commit. */
async function readCommit(root: string, hash: string, where: readonly string[]): Promise<GraphCommit & { body: string }> {
  const output = await readHg(['log', `--rev=id("${hash}")`, DETAIL_TEMPLATE, ...where], root);
  if (!output) throw new Error(`Commit not found: ${hash}`);
  const row = JSON.parse(output) as Row & { desc: string };
  const body = row.desc.split('\n').slice(1).join('\n').replace(/^\n+/, '');
  return { ...commitOf(row), body, isHead: false, refs: { heads: [], remotes: [], tags: [] } };
}

/** Add each ref's name to the commit it points at, when that commit is in the page. */
function addNames(byHash: Map<string, GraphCommit>, refs: ReadonlyArray<{ name: string; hash: string }>, kind: 'heads' | 'tags'): void {
  for (const ref of refs) {
    const commit = byHash.get(ref.hash);
    if (!commit) continue;
    commit.refs ??= { heads: [], remotes: [], tags: [] };
    commit.refs[kind].push(ref.name);
  }
}

/** Put on each commit the names that point at it, and mark the one checked out. */
function labelCommits(commits: GraphCommit[], refs: GraphRefs | null, headHash: string | null): void {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  if (refs) {
    addNames(byHash, refs.heads, 'heads');
    addNames(byHash, refs.tags, 'tags');
  }
  const head = byHash.get(headHash ?? '');
  if (head) head.isHead = true;
}

export { pageHashes, readCommits, readCommit, labelCommits };
