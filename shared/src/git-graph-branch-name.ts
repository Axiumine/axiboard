// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name of the branch a record of the history is on, for "Copy Branch Name": the branch written on the
// record, or the one its line leads to. Nothing is guessed: a record whose line ends in no branch has no name.
//
// Shared with the phone app: no DOM, no Node.
import { computeGitGraphLayout } from './git-graph-layout';

/** A branch of a record: its name, or an object holding it (a remote's `name` comes without the remote). */
type BranchRef = string | { name?: string } | null | undefined;

type BranchRow = {
  hash: string;
  parents?: string[];
  /** 'commit' when left out; a stash and the uncommitted changes are on no line. */
  kind?: string;
  refs?: { heads?: BranchRef[]; remotes?: { remote?: string; name?: string }[] };
};

function refName(ref: BranchRef): string {
  return (typeof ref === 'string' ? ref : ref?.name) || '';
}

/** The branch written on a record: a local one (the checked out one first), else a remote's (origin first). */
function writtenBranch(row: BranchRow, currentBranch: string | null | undefined): string | undefined {
  const heads = (row.refs?.heads ?? []).map(refName).filter(Boolean);
  if (heads.length) return heads.find((name) => name === currentBranch) ?? heads[0];
  // origin/HEAD only says which branch is the remote's default: it is no branch of its own.
  const remotes = (row.refs?.remotes ?? []).filter((ref) => refName(ref) && ref.name !== 'HEAD');
  return (remotes.find((ref) => ref.remote === 'origin') ?? remotes[0])?.name;
}

/** The records that continue a line upwards: those whose first parent is the record. */
function continuations(rows: readonly BranchRow[]): Map<string, BranchRow[]> {
  const above = new Map<string, BranchRow[]>();
  for (const row of rows) {
    const parent = row.parents?.[0];
    if (parent === undefined || (row.kind ?? 'commit') !== 'commit') continue;
    const found = above.get(parent);
    if (found) found.push(row);
    else above.set(parent, [row]);
  }
  return above;
}

/** The column each record is drawn in, as the History lays it out. */
function lanesOf(rows: readonly BranchRow[]): Map<string, number> {
  const drawn = computeGitGraphLayout(rows.map((row) => ({ hash: row.hash, parents: row.parents ?? [] })));
  return new Map(drawn.map((row) => [row.hash, row.lane]));
}

/**
 * The branch of the record `hash` among `rows` (newest first, as the History shows them), or undefined when it
 * is not known. Without a branch of its own, the record's line is followed upwards, first the record drawn in
 * the same column; a line that only goes on into a merge of another branch leads nowhere.
 */
function branchNameOf(rows: readonly BranchRow[], hash: string, currentBranch?: string | null): string | undefined {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- the hash of a commit of the graph, which is no secret
  const start = rows.find((row) => row.hash === hash);
  if (!start) return undefined;
  const written = writtenBranch(start, currentBranch);
  if (written) return written;
  const above = continuations(rows);
  const lanes = lanesOf(rows);
  const seen = new Set<string>([hash]);
  const pending: BranchRow[] = [start];
  for (let row = pending.pop(); row; row = pending.pop()) {
    const found = writtenBranch(row, currentBranch);
    if (found) return found;
    const lane = lanes.get(row.hash);
    // Last in, first out: the record of the same column is pushed last, and so is followed first.
    const next = [...(above.get(row.hash) ?? [])].sort((a, b) => Number(lanes.get(a.hash) === lane) - Number(lanes.get(b.hash) === lane));
    for (const child of next) {
      if (seen.has(child.hash)) continue;
      seen.add(child.hash);
      pending.push(child);
    }
  }
  return undefined;
}

export type { BranchRow };

export { branchNameOf };
