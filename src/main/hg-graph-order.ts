// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-order.ts — which commits the Mercurial History shows, and in what order. hg has no `--date-order`
// and no `--first-parent`: the graph of parents is read once and walked here. A child always comes before its
// parents (the lanes are drawn so), and among those free to come, the newest (date) or the line last met (topo).

import { readHg } from './hg-exec';

interface DagNode {
  rev: number;
  hash: string;
  time: number;
  parents: DagNode[];
}

interface Queue {
  push(node: DagNode): void;
  pop(): DagNode | undefined;
}

/** Every visible commit, by hash, in the order of hg's revision numbers (a parent before its children). */
async function readDag(root: string): Promise<Map<string, DagNode>> {
  const output = await readHg(['log', '--rev=all()', '--template={rev} {node} {p1rev} {p2rev} {date|hgdate}\\n'], root);
  const byRev = new Map<string, DagNode>();
  const byHash = new Map<string, DagNode>();
  for (const line of output.split('\n').filter(Boolean)) {
    const [rev = '', hash = '', p1 = '', p2 = '', time = ''] = line.split(' ');
    const parents = [p1, p2].flatMap((parent) => byRev.get(parent) ?? []);
    const node = { rev: Number(rev), hash, time: Number(time), parents };
    byRev.set(rev, node);
    byHash.set(hash, node);
  }
  return byHash;
}

/** The commits `starts` reach, through every parent or the first one only. */
function reachable(starts: readonly DagNode[], firstOnly: boolean): Set<DagNode> {
  const seen = new Set<DagNode>();
  const left = [...starts];
  for (let node = left.pop(); node; node = left.pop()) {
    if (seen.has(node)) continue;
    seen.add(node);
    for (const parent of firstOnly ? node.parents.slice(0, 1) : node.parents) left.push(parent);
  }
  return seen;
}

const newer = (a: DagNode, b: DagNode): boolean => (a.time - b.time || a.rev - b.rev) > 0;

/** A binary heap that gives the newest commit first. */
function dateQueue(): Queue {
  const heap: DagNode[] = [];
  const swap = (a: number, b: number): void => {
    const one = heap.at(a);
    const other = heap.at(b);
    if (one && other) [heap[a], heap[b]] = [other, one];
  };
  const above = (a: number, b: number): boolean => {
    const one = heap.at(a);
    const other = heap.at(b);
    return !!one && !!other && newer(one, other);
  };
  const sink = (at: number): void => {
    const left = 2 * at + 1;
    const child = above(left + 1, left) ? left + 1 : left;
    if (!above(child, at)) return;
    swap(at, child);
    sink(child);
  };
  return {
    push(node) {
      heap.push(node);
      for (let at = heap.length - 1; at > 0 && above(at, (at - 1) >> 1); at = (at - 1) >> 1) swap(at, (at - 1) >> 1);
    },
    pop() {
      swap(0, heap.length - 1);
      const top = heap.pop();
      sink(0);
      return top;
    },
  };
}

/** How many children of each commit of `set` are in it. */
function childCounts(set: ReadonlySet<DagNode>): Map<DagNode, number> {
  const counts = new Map<DagNode, number>();
  for (const node of set) {
    for (const parent of node.parents) if (set.has(parent)) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  return counts;
}

/** The first `want` commits of `set`, each after all of its children. */
function ordered(set: ReadonlySet<DagNode>, order: string, want: number): DagNode[] {
  const waiting = childCounts(set);
  // A plain array is a stack: the line of the last parent pushed is followed to its end first.
  const ready: Queue = order === 'topo' ? ([] as DagNode[]) : dateQueue();
  for (const node of [...set].filter((one) => !waiting.has(one)).sort((a, b) => a.rev - b.rev)) ready.push(node);
  const out: DagNode[] = [];
  for (let node = ready.pop(); node && out.length < want; node = ready.pop()) {
    out.push(node);
    for (const parent of node.parents) {
      const left = waiting.get(parent);
      if (left === 1) ready.push(parent);
      if (left !== undefined) waiting.set(parent, left - 1);
    }
  }
  return out;
}

export { readDag, reachable, ordered };
export type { DagNode };
