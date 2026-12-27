// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last pipelines of a project in few words, for the Overview: two requests, whatever their number, where the Pipelines
// view (pipelines.ts) reads each of its pipelines for all that a row of its own shows.
import { dig, nodes, num, str, text, type Node } from '../gql-read';
import { graphql, projectEndpoint, restGet } from './api';
import { normalizePipeline } from './pipelines';
import { queryOf, rec, type Failed } from './pipelines-common';
import { targetFor } from './pipelines-target';
import { isList } from '../../common/unknown-values';

export interface BriefPipeline {
  id: number;
  iid: number | null;
  name: string;
  status: string;
  branch: string;
  /** The subject of its commit; empty where the server does not say. */
  title: string;
  startedAt: string | null;
  /** Milliseconds; null while it is not over, and where the server does not say. */
  took: number | null;
}

export interface BriefOptions {
  remote?: string | null;
  /** The pipelines of this branch only. */
  ref?: string | null;
  count: number;
}

/** What the list of pipelines leaves out. */
const MORE_QUERY = `query($path: ID!, $ref: String, $count: Int!) {
  project(fullPath: $path) { pipelines(ref: $ref, first: $count) { nodes { iid duration commit { title } } } }
}`;

export async function briefPipelines(dir: string, { remote = null, ref = null, count }: BriefOptions): Promise<{ ok: true; items: BriefPipeline[]; total: number | null } | Failed> {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const query = queryOf({ per_page: count, order_by: 'id', sort: 'desc', ref });
  const [list, more] = await Promise.all([restGet(target, projectEndpoint(target, `/pipelines?${query}`)), graphql<Node>(target.host, MORE_QUERY, { path: target.path, ref, count })]);
  if ('error' in list) return list;
  // A server that does not answer that is only less told of.
  const byIid = new Map('error' in more ? [] : nodes(dig(more.data, 'project', 'pipelines')).map((node) => [Number(node.iid), node]));
  const items = (isList(list.json) ? list.json : [])
    .map(normalizePipeline)
    .filter((row) => row !== null)
    .map((row): BriefPipeline => {
      const node = row.iid === null ? undefined : byIid.get(row.iid);
      const seconds = num(node?.duration);
      return {
        id: row.id,
        iid: row.iid,
        name: row.name ?? '',
        status: row.status,
        branch: row.mrIid === null ? row.ref : `!${row.mrIid}`,
        title: str(dig(node, 'commit', 'title')),
        startedAt: row.startedAt ?? row.createdAt,
        took: seconds > 0 ? seconds * 1000 : null,
      };
    });
  return { ok: true, items, total: list.total };
}

/** The project's default branch; empty for one with nothing in it yet. */
export async function defaultBranch(dir: string, remote: string | null): Promise<{ ok: true; branch: string } | Failed> {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const answer = await restGet(target, projectEndpoint(target));
  return 'error' in answer ? answer : { ok: true, branch: text(rec(answer.json).default_branch) ?? '' };
}
