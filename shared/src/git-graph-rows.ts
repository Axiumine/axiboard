// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Git Graph: the commit next to one along the graph's lines, which rows are muted, and which remote
// branch shares a label with a local one.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

type Edge = { parentHash: string; style?: string | undefined };

/** The rows, newest first, and the layout of the graph, which has one entry for each. */
type Walk = { rows: readonly { hash: string }[]; layout: readonly ({ edges?: readonly Edge[] | undefined } | undefined)[] };

/**
 * The commit next to `hash`: its parent (`dir` > 0) or its child. `other`: across a fork or a merge instead of along the
 * branch. Null where there is none, or `hash` is not among the rows.
 */
function branchNeighbor(walk: Walk, hash: string, dir: number, other: boolean): string | null {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash or a row's key, which is no secret
  const index = walk.rows.findIndex((row) => row.hash === hash);
  if (index < 0) return null;
  const along = (edge: Edge): boolean => (edge.style === 'same-lane') !== other;
  const edges = (at: number): readonly Edge[] => walk.layout[at]?.edges ?? [];
  if (dir > 0) return edges(index).find(along)?.parentHash ?? null;
  let child: string | null = null;
  // The last that matches is the nearest above.
  walk.rows.slice(0, index).forEach((row, at) => {
    if (edges(at).some((edge) => along(edge) && edge.parentHash === hash)) child = row.hash;
  });
  return child;
}

/** A merge commit is muted unless the setting says not to; a stash and the Uncommitted Changes never are. */
function isMutedMerge(row: { parents?: readonly string[] | undefined; kind?: string | undefined }, mute: boolean | undefined): boolean {
  return mute !== false && (row.parents || []).length > 1 && row.kind !== 'stash' && row.kind !== 'uncommitted';
}

type Commit = { hash: string; parents: readonly string[]; folder: string; kind: string; isHead?: boolean | undefined };

/** The commits that are not ancestors of their repository's HEAD. A repository whose HEAD is not loaded mutes none. */
function nonAncestors(rows: readonly Commit[]): Set<string> {
  const heads = rows.filter((row) => row.isHead);
  const folders = new Set(heads.map((row) => row.folder));
  const parents = new Map(rows.map((row) => [row.hash, row.parents]));
  const queue = heads.map((row) => row.hash);
  const reached = new Set<string>();
  for (const hash of queue) {
    if (reached.has(hash)) continue;
    reached.add(hash);
    queue.push(...(parents.get(hash) ?? []));
  }
  return new Set(rows.filter((row) => row.kind === 'commit' && folders.has(row.folder) && !reached.has(row.hash)).map((row) => row.hash));
}

/** The remote branch drawn in one label with a local branch: one of the same name that no other label took. */
function pairedRemote<R extends { remote: string; name: string }>(remotes: readonly R[], name: string, used: ReadonlySet<string>): R | undefined {
  return remotes.find((r) => r.name === name && !used.has(`${r.remote}/${r.name}`));
}

export { branchNeighbor, isMutedMerge, nonAncestors, pairedRemote };
