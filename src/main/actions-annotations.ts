// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The annotations of a run's jobs, read with GraphQL.

import * as pr from './pull-requests';
import { textOf } from './actions-checks';
import { normalizeAnnotation, orEmpty, orNull, present } from './actions-normalize';
import type { GqlAnnotation, GqlAnswer, GqlCheckRuns, Target } from './actions-types';

const ANNOTATIONS_PER_JOB = 50;

export type JobAnnotations = Record<string, { items: ReturnType<typeof normalizeAnnotation>[]; total: number }>;

export const ANNOTATIONS_QUERY = `query($id: ID!, $after: String) {
  node(id: $id) {
    ... on CheckSuite {
      checkRuns(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          annotations(first: ${ANNOTATIONS_PER_JOB}) {
            totalCount
            nodes { path title message rawDetails annotationLevel location { start { line column } end { line column } } }
          }
        }
      }
    }
  }
}`;

const isNodeId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_=+/-]{4,200}$/.test(v);

const pointOf = (point: { line?: number; column?: number } | null | undefined) => ({ line: orNull(point?.line), column: orNull(point?.column) });

function fromGql(a: GqlAnnotation) {
  const start = pointOf(a.location?.start);
  const end = pointOf(a.location?.end);
  return {
    path: orEmpty(a.path),
    startLine: start.line,
    endLine: end.line,
    startColumn: start.column,
    endColumn: end.column,
    level: textOf(a.annotationLevel || 'NOTICE').toLowerCase(),
    title: orEmpty(a.title),
    message: orEmpty(a.message),
    details: orEmpty(a.rawDetails),
    url: '',
  };
}

/** Notes in `byJob` the annotations of the check runs of one page. */
function noteCheckRuns(byJob: JobAnnotations, connection: GqlCheckRuns): void {
  for (const run of connection.nodes || []) {
    if (!run?.databaseId) continue;
    const list = (run.annotations?.nodes || []).filter(present).map(fromGql);
    if (list.length) byJob[run.databaseId] = { items: list, total: run.annotations?.totalCount || list.length };
  }
}

/**
 * The annotations of a run's jobs, by job id, in one GraphQL read of the run's
 * check suite (a job is a check run) instead of one REST read per job.
 */
export async function runAnnotations(target: Target, nodeId: unknown) {
  const byJob: JobAnnotations = {};
  if (!isNodeId(nodeId)) return byJob;
  let after: string | null | undefined = null;
  for (let page = 0; page < 5; page++) {
    const answer = (await pr.graphql(target, ANNOTATIONS_QUERY, { id: nodeId, after }, pr.READ_TIMEOUT_MS, { repository: false })) as GqlAnswer<{ node?: { checkRuns?: GqlCheckRuns } | null } | null>;
    if (!answer.ok) return byJob;
    const connection = answer.data?.node?.checkRuns;
    if (!connection) return byJob;
    noteCheckRuns(byJob, connection);
    if (!connection.pageInfo?.hasNextPage) break;
    after = connection.pageInfo.endCursor;
  }
  return byJob;
}
