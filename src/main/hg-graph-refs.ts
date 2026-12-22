// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-refs.ts — what Mercurial names, in the shape of git's refs: the branches of the History are the
// bookmarks and the heads of the named branches; the tags are the tags; there are no remote branches.

import { readHg } from './hg-exec';
import { NULL_NODE } from './hg-graph-rev';
import type { GraphRefs } from './git-graph-service';

interface Bookmark { bookmark: string; node: string; active: boolean }
interface Branch { branch: string; node: string }
interface Tag { tag: string; node: string }
type Head = GraphRefs['heads'][number];

async function readList<T>(root: string, command: string): Promise<T[]> {
  return JSON.parse(await readHg([command, '--template=json'], root, { raw: true })) as T[];
}

/** By name, as git lists its refs. */
function byName<T extends { name: string }>(refs: T[]): T[] {
  return refs.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** The tags, without `tip`, which hg gives to whatever is newest. */
async function readHgTags(root: string): Promise<GraphRefs['tags']> {
  const tags = await readList<Tag>(root, 'tags');
  return byName(tags.filter((tag) => tag.tag !== 'tip').map((tag) => ({ name: tag.tag, hash: tag.node, annotated: false })));
}

/** The working directory's first parent (null before the first commit) and the branch the next commit is on. */
async function workingParent(root: string): Promise<{ headHash: string | null; branch: string }> {
  const output = await readHg(['log', '--rev=.', '--rev=wdir()', '--template={node}\\0{branch}\\0'], root, { raw: true });
  const [node = NULL_NODE, , , branch = ''] = output.split('\0');
  return { headHash: node === NULL_NODE ? null : node, branch };
}

/**
 * The named branches beside the bookmarks: not one that has a bookmark's name, and not `default` when a
 * bookmark already sits on its head, unless it is what is checked out (`current`, null with an active bookmark).
 */
function namedHeads(branches: Branch[], marks: Head[], current: string | null): Head[] {
  const names = new Set(marks.map((mark) => mark.name));
  const marked = new Set(marks.map((mark) => mark.hash));
  const doubled = (branch: Branch): boolean => branch.branch === 'default' && current !== 'default' && marked.has(branch.node);
  return branches
    .filter((branch) => !names.has(branch.branch) && !doubled(branch))
    .map((branch) => ({ name: branch.branch, hash: branch.node, isHead: branch.branch === current, upstream: null }));
}

/** A repository's refs and the commit checked out. The head ref is the active bookmark, else the current branch. */
async function readHgRefs(root: string): Promise<{ refs: GraphRefs; headHash: string | null }> {
  const [at, bookmarks, branches, tags] = await Promise.all([
    workingParent(root), readList<Bookmark>(root, 'bookmarks'), readList<Branch>(root, 'branches'), readHgTags(root),
  ]);
  const current = bookmarks.some((mark) => mark.active) ? null : at.branch;
  const marks: Head[] = bookmarks.map((mark) => ({ name: mark.bookmark, hash: mark.node, isHead: mark.active, upstream: null }));
  const heads = [...marks, ...namedHeads(branches, marks, current)];
  // A branch just named, or a closed one, is in no list: it is still what is checked out.
  if (current !== null && at.headHash && !heads.some((head) => head.name === current)) {
    heads.push({ name: current, hash: at.headHash, isHead: true, upstream: null });
  }
  return { refs: { heads: byName(heads), remotes: [], tags }, headHash: at.headHash };
}

export { readHgRefs, readHgTags };
