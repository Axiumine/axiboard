// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which branches GitHub merged through a pull request, at the very commit they are on here. A squash or a rebase on
// GitHub leaves nothing in the history that says so (worktree-merged.ts).

import * as pr from './pull-requests';

/** A local branch and the commit it is on. */
export interface BranchAt {
  branch: string;
  head: string;
}

interface MergedNode {
  number: number;
  headRefOid: string;
}

/** `found`: the number of the pull request by branch. `error`: GitHub was asked and did not answer. */
export interface MergedAnswer {
  found: Map<string, number>;
  error?: string;
}

// Branches in one request: each is a search of its own for GitHub.
export const PER_REQUEST = 20;
// The dialog waits for the answer.
const TIMEOUT_MS = 15_000;

const fieldFor = (name: string): string => `${name}: pullRequests(headRefName: $${name}, baseRefName: $base, states: MERGED, first: 10, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number headRefOid } }`;

/** One field for each name: a branch goes in as a variable, never in the text. */
function queryFor(names: string[]): string {
  const variables = ['$owner: String!', '$repo: String!', '$base: String!', ...names.map((name) => `$${name}: String!`)].join(', ');
  return `query(${variables}) {
  repository(owner: $owner, name: $repo) {
    ${names.map(fieldFor).join('\n    ')}
  }
}`;
}

/** The branches of `asked` that a pull request merged into `base`, with nothing committed since. */
export async function mergedPullRequests(dir: string, base: string, asked: readonly BranchAt[]): Promise<MergedAnswer> {
  const found = new Map<string, number>();
  if (!asked.length) return { found };
  const { target } = await pr.targetFor(dir, null);
  if (!target) return { found };
  for (let start = 0; start < asked.length; start += PER_REQUEST) {
    const some = new Map(asked.slice(start, start + PER_REQUEST).map((item, i) => [`b${i}`, item]));
    const answer = await pr.graphql<{ repository: Partial<Record<string, { nodes: MergedNode[] }>> }>(
      target,
      queryFor([...some.keys()]),
      {
        owner: target.owner,
        repo: target.repo,
        base,
        ...Object.fromEntries([...some].map(([name, item]) => [name, item.branch])),
      },
      TIMEOUT_MS,
    );
    if (!answer.ok) return { found, error: answer.error };
    for (const [name, { branch, head }] of some) {
      const merged = answer.data.repository[name]?.nodes.find((node) => node.headRefOid === head);
      if (merged) found.set(branch, merged.number);
    }
  }
  return { found };
}
