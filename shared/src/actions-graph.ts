// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The job graph's shape: which job of the workflow file each job of a run belongs to, its column and
// its edges (part of actions-model.ts). No DOM, no Node.
import type { Graph, GraphNode, JobLike } from './actions-types';
import { textOf } from './text-of';

type GraphDef = { key: string; name: string; needs: string[]; matrix: boolean; reusable: boolean; pattern: RegExp | null; jobs: JobLike[] };

function baseOf(apiName: unknown): string {
  const name = textOf(apiName || '');
  const slash = name.indexOf(' / ');
  const paren = name.indexOf(' (');
  const cuts = [slash, paren].filter((i) => i > 0);
  return cuts.length ? name.slice(0, Math.min(...cuts)) : name;
}

/** Puts each job of the run in the node of the file's job it belongs to; returns those put. */
function placeJobs(nodes: GraphDef[], jobs: JobLike[]): Set<JobLike> {
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const taken = new Set<JobLike>();
  const place = (job: JobLike, node: GraphDef) => {
    node.jobs.push(job);
    taken.add(job);
  };
  const placeNamed = (job: JobLike, name: string) => {
    const node = byName.get(name);
    if (node && !node.pattern) place(job, node);
  };
  // Exact names first, then a matrix's or a reusable workflow's children, then patterns.
  for (const job of jobs) placeNamed(job, job.name);
  for (const job of jobs) if (!taken.has(job)) placeNamed(job, baseOf(job.name));
  for (const job of jobs) {
    if (taken.has(job)) continue;
    const node = nodes.find((n) => n.pattern && (n.pattern.test(job.name) || n.pattern.test(baseOf(job.name))));
    if (node) place(job, node);
  }
  return taken;
}

/** Depth: the longest chain of needs before a job (a cycle counts as none). */
function depthReader(nodes: GraphDef[]): (node: GraphDef) => number {
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (node: GraphDef): number => {
    const known = depth.get(node.key);
    if (known !== undefined) return known;
    if (visiting.has(node.key)) return 0;
    visiting.add(node.key);
    let d = 0;
    for (const need of node.needs) {
      const other = nodes.find((n) => n.key === need);
      if (other) d = Math.max(d, depthOf(other) + 1);
    }
    visiting.delete(node.key);
    depth.set(node.key, d);
    return d;
  };
  return depthOf;
}

function addToColumn(columns: GraphNode[][], node: GraphNode): void {
  const column = columns.at(node.column) ?? [];
  columns[node.column] = column;
  column.push(node);
}

/** An edge for every `needs`. */
function graphEdges(nodes: GraphNode[]): Graph['edges'] {
  const edges: Graph['edges'] = [];
  for (const node of nodes) for (const need of node.needs) edges.push({ from: need, to: node.key });
  return edges;
}

export { placeJobs, depthReader, addToColumn, graphEdges };
export type { GraphDef };
