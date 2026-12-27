// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-overlap.ts — the files of one merge request and of the 30 open ones updated last, in one GraphQL
// query (diffStats gives paths without reading a diff), so a page asks GitLab only once more.

import { graphql } from './api';
import { targetFor } from './mr-target';
import { overlapOf } from '../../common/pr-overlap';

const OTHERS = 30;

const OVERLAP_QUERY = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) {
    own: mergeRequest(iid: $iid) { diffStats { path } }
    open: mergeRequests(state: opened, sort: UPDATED_DESC, first: ${OTHERS}) {
      count
      nodes { iid title webUrl diffStats { path } }
    }
  }
}`;

interface FilesNode {
  diffStats?: { path: string }[] | null;
}

interface OtherNode extends FilesNode {
  iid: string;
  title: string;
  webUrl: string;
}

interface OverlapData {
  project?: { own?: FilesNode | null; open: { count: number; nodes: OtherNode[] } } | null;
}

/** GitLab gives every path of a merge request: none is cut. */
const filesOf = (node: FilesNode) => ({ files: (node.diffStats ?? []).map((stat) => stat.path), cut: false });

export async function gitlabOverlap(dir: string, remote: string | null, iid: number) {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const answer = await graphql<OverlapData>(target.host, OVERLAP_QUERY, { path: target.path, iid: String(iid) });
  if ('error' in answer) return answer;
  const own = answer.data.project?.own;
  const open = answer.data.project?.open;
  if (!own || !open) return { error: 'GitLab has no such merge request', code: 'glab-failed' };
  const others = open.nodes.filter((node) => node.iid !== String(iid)).map((node) => ({ number: Number(node.iid), title: node.title, url: node.webUrl, ...filesOf(node) }));
  // The one opened is open too: it counts in count.
  return overlapOf(filesOf(own), others, open.count - 1 > others.length);
}
