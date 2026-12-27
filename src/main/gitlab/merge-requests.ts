// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-requests.ts — what the Merge Requests view lists: a page of the project's merge requests for a state and
// filters, with how many there are open, merged and closed for the same filters, and each row's pipeline and
// approval when GitLab's GraphQL tells them (the REST list has neither). What a merge request shows and what is
// changed in it are merge-request-detail.ts and merge-request-edits.ts.
//
// Everything goes through `glab api` (api.ts). A missing field or a server that does not know the GraphQL fields is
// "not available" for the row, never an error of the list.

import { graphql, projectEndpoint, restGet } from './api';
import type { Target } from './api';
import { readFilters, queryOf } from './merge-request-filters';
import type { Filters, MrState } from './merge-request-filters';
import { baseOf, rowOf } from './merge-request-shapes';
import type { MrRow } from './merge-request-shapes';
import { targetFor, targetSummary } from './mr-target';
import { dig, nodes, str } from '../gql-read';
import type { Node } from '../gql-read';
import { isList } from '../../common/unknown-values';

const PAGE_SIZE = 30;

const COUNTED = ['opened', 'merged', 'closed'] as const;

export interface Counts {
  opened: number | null;
  merged: number | null;
  closed: number | null;
  all: number | null;
}

const DECORATE_QUERY = `query($path: ID!, $iids: [String!]) {
  project(fullPath: $path) {
    mergeRequests(iids: $iids, first: 100) { nodes { iid approved approvalsLeft approvedBy(first: 1) { nodes { username } } headPipeline { status } } }
  }
}`;

/** The pipelines' status in the words of REST (success, running, failed), which GraphQL gives in capitals. */
const restStatus = (status: string): string => status.toLowerCase();

/** Null when there is nothing to say: where no approval is required GitLab says that it is approved, though nobody did. */
function approvalOf(node: Node): MrRow['approval'] {
  const approved = node.approved === true && nodes(node.approvedBy).length > 0;
  const left = typeof node.approvalsLeft === 'number' ? node.approvalsLeft : 0;
  return approved || left > 0 ? { approved, left } : null;
}

/** The pipeline and the approval of the rows, from GraphQL; the rows are left as they are when it cannot answer. */
async function decorate(target: Target, items: MrRow[]): Promise<boolean> {
  if (!items.length) return false;
  const answer = await graphql<Node>(target.host, DECORATE_QUERY, { path: target.path, iids: items.map((row) => String(row.iid)) });
  if ('error' in answer) return false;
  const byIid = new Map(nodes(dig(answer.data, 'project', 'mergeRequests')).map((node) => [str(node.iid), node]));
  for (const row of items) {
    const node = byIid.get(String(row.iid));
    if (!node) continue;
    const status = str(dig(node, 'headPipeline', 'status'));
    if (status && !row.pipeline) row.pipeline = { id: 0, status: restStatus(status), url: null };
    row.approval = approvalOf(node);
  }
  return true;
}

/** How many merge requests a state has for the filters: GitLab's X-Total of a page of one; null when it does not say. */
async function countOf(target: Target, filters: Filters, state: MrState): Promise<number | null> {
  const answer = await restGet(target, projectEndpoint(target, `/merge_requests${queryOf(filters, { state, page: 1, perPage: 1 })}`));
  return 'error' in answer ? null : answer.total;
}

/** The sum of the counts, or null when one of them is not known. */
const sumOf = (parts: (number | null)[]): number | null => parts.reduce<number | null>((all, part) => (all === null || part === null ? null : all + part), 0);

async function readCounts(target: Target, filters: Filters): Promise<Counts> {
  const [opened = null, merged = null, closed = null] = await Promise.all(COUNTED.map((name) => countOf(target, filters, name)));
  return { opened, merged, closed, all: sumOf([opened, merged, closed]) };
}

export interface ListOptions {
  remote?: string | null;
  [filter: string]: unknown;
}

/** A page of the folder's project's merge requests: { ok, items, nextPage, counts, … } or { error, code }. */
export async function list(dir: string, opts: ListOptions = {}) {
  const filters = readFilters(opts);
  if ('error' in filters) return filters;
  const found = await targetFor(dir, opts.remote ?? null);
  if (found.failure) return found.failure;
  const { target } = found;
  const state = filters.state ?? 'opened';
  const page = filters.page ?? 1;
  const query = queryOf(filters, { state, page, perPage: PAGE_SIZE });
  const [answer, counts] = await Promise.all([restGet(target, projectEndpoint(target, `/merge_requests${query}`)), readCounts(target, filters)]);
  const summary = targetSummary(target);
  if ('error' in answer) return { ...answer, ...summary };
  const base = baseOf(target.host);
  const items = (isList(answer.json) ? answer.json : []).filter((item): item is Node => typeof item === 'object' && item !== null).map((item) => rowOf(item, base));
  const decorated = await decorate(target, items);
  return { ok: true as const, ...summary, state, page, items, nextPage: answer.nextPage, total: answer.total, counts, decorated };
}
