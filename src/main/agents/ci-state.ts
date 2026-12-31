// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of a branch or of a pull request as wait_until asks about them: one question to GitHub or GitLab, through
// gh and glab, at most once a minute for the same one.

import { fieldsOf, isList } from '../../common/unknown-values';
import { projectEndpoint, restGet } from '../gitlab/api';
import { targetFor } from '../gitlab/mr-target';
import { graphql, resolveRepo } from '../pull-requests';
import type { CheckState } from './wait-conditions';

export interface CiRef {
  branch?: string;
  pullRequest?: number;
}

const ROLLUP = 'statusCheckRollup { state }';
const BRANCH_QUERY = `query($owner: String!, $repo: String!, $ref: String!) {
  repository(owner: $owner, name: $repo) { ref(qualifiedName: $ref) { target { ... on Commit { ${ROLLUP} } } } }
}`;
const PULL_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) { commits(last: 1) { nodes { commit { ${ROLLUP} } } } } }
}`;

const first = (value: unknown): unknown => (isList(value) ? value[0] : undefined);

/** GitHub's word for the checks, in ours. */
export function githubState(repository: unknown, { pullRequest }: CiRef): CheckState {
  const { ref, pullRequest: pull } = fieldsOf(repository);
  const commit = pullRequest === undefined ? fieldsOf(ref).target : fieldsOf(first(fieldsOf(fieldsOf(pull).commits).nodes)).commit;
  if (commit === undefined || commit === null) return 'unknown';
  const { state } = fieldsOf(fieldsOf(commit).statusCheckRollup);
  if (state === undefined) return 'none';
  if (state === 'SUCCESS') return 'success';
  return state === 'FAILURE' || state === 'ERROR' ? 'failure' : 'pending';
}

/** GitLab's word for a pipeline, in ours. */
export function gitlabState(pipeline: unknown): CheckState {
  const { status } = fieldsOf(pipeline);
  if (typeof status !== 'string') return 'none';
  if (status === 'success' || status === 'skipped') return 'success';
  return status === 'failed' || status === 'canceled' ? 'failure' : 'pending';
}

async function gitlabChecks(dir: string, { branch, pullRequest }: CiRef): Promise<CheckState> {
  const { target } = await targetFor(dir);
  if (!target) return 'unknown';
  const rest = pullRequest === undefined ? `/pipelines?ref=${encodeURIComponent(branch ?? '')}&per_page=1` : `/merge_requests/${pullRequest}`;
  const answer = await restGet(target, projectEndpoint(target, rest));
  if ('error' in answer) return 'unknown';
  return gitlabState(pullRequest === undefined ? first(answer.json) : fieldsOf(answer.json).head_pipeline);
}

async function read(dir: string, ref: CiRef): Promise<CheckState> {
  const repository = await resolveRepo(dir);
  if (!repository) return gitlabChecks(dir, ref);
  const { owner, repo } = repository;
  const answer = ref.pullRequest === undefined ? await graphql<unknown>(repository, BRANCH_QUERY, { owner, repo, ref: `refs/heads/${ref.branch ?? ''}` }) : await graphql<unknown>(repository, PULL_QUERY, { owner, repo, number: ref.pullRequest });
  return 'error' in answer ? 'unknown' : githubState(fieldsOf(answer.data).repository, ref);
}

const EVERY_MS = 60_000;

/** `checks` for the waits: a read that fails is 'unknown', and the wait goes on. */
export function checksReader(now: () => number, ask: typeof read = read): (dir: string, ref: CiRef) => Promise<CheckState> {
  const kept = new Map<string, { at: number; state: Promise<CheckState> }>();
  return (dir, ref) => {
    const key = JSON.stringify([dir, ref.branch, ref.pullRequest]);
    const last = kept.get(key);
    if (last && now() - last.at < EVERY_MS) return last.state;
    const state = ask(dir, ref).catch((): CheckState => 'unknown');
    kept.set(key, { at: now(), state });
    return state;
  };
}
