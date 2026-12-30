// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a resolution is pushed: the branch of the pull request (GitLab: merge request), in its own repository, which
// is a fork's when the request comes from one. When that repository cannot be told for sure, nothing is pushed.

import { projectEndpoint, restGet } from './gitlab/api';
import { targetFor as gitlabTarget } from './gitlab/mr-target';
import { isBranchName, sourceOf, urlOf, type Failure, type Request } from './pull-request-conflicts';
import * as pr from './pull-requests';
import { fieldsIn } from '../common/unknown-values';

/** What git pushes to, and the branch. */
export type PushTarget = { source: string; branch: string } | { failure: Failure };

/** What the forge says of the request's branch, with the repository of the remote to compare it with. */
interface Head {
  branch: unknown;
  slug: unknown;
  open: boolean;
  remotes: { remote: string; remotes: { name: string; slug: string }[] };
}

const SEGMENT = /^[\w.-]+$/;

/** `owner/repo`, or a GitLab project's path: two names or more, of plain characters. */
const isSlug = (slug: string): boolean => slug.includes('/') && slug.split('/').every((part) => SEGMENT.test(part));
const unreadable = { failure: { error: 'The branch of the request could not be read.', code: 'gh-failed' } };

async function githubHead(dir: string, { number, remote }: Request): Promise<Head | { failure: Failure }> {
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return { failure };
  const endpoint = `repos/${target.owner}/${target.repo}/pulls/${number}`;
  const result = await pr.run(['api', '--hostname', target.host, endpoint, '--jq', '{branch: .head.ref, repo: .head.repo.full_name, state: .state}'], { timeoutMs: pr.READ_TIMEOUT_MS });
  if (result.code !== 0) return { failure: pr.ghFailure(result, target) };
  const answer = fieldsIn(JSON.parse(result.stdout));
  return { branch: answer.branch, slug: answer.repo, open: answer.state === 'open', remotes: target };
}

async function gitlabHead(dir: string, { number, remote }: Request): Promise<Head | { failure: Failure }> {
  const { target, failure } = await gitlabTarget(dir, remote);
  if (failure) return { failure };
  const answer = await restGet(target, projectEndpoint(target, `/merge_requests/${number}`));
  if ('error' in answer) return { failure: answer };
  const mr = fieldsIn(answer.json);
  let slug: unknown = target.path;
  if (mr.source_project_id !== mr.target_project_id) {
    const project = await restGet(target, `projects/${Number(mr.source_project_id)}`);
    if ('error' in project) return { failure: project };
    slug = fieldsIn(project.json).path_with_namespace;
  }
  return { branch: mr.source_branch, slug, open: mr.state === 'opened', remotes: target };
}

/** The repository and branch to push a resolution of the request to. */
export async function pushTarget(dir: string, request: Request): Promise<PushTarget> {
  const head = await (request.forge === 'github' ? githubHead(dir, request) : gitlabHead(dir, request));
  if ('failure' in head) return head;
  const { branch, slug, open, remotes } = head;
  if (!open) return { failure: { error: 'The request is no longer open.', code: 'closed' } };
  if (typeof branch !== 'string' || typeof slug !== 'string' || !isSlug(slug) || !(await isBranchName(dir, branch))) return unreadable;
  const source = sourceOf(remotes, slug, await urlOf(dir, remotes.remote));
  return source ? { source, branch } : { failure: { error: `Axiboard cannot tell the address of ${slug}: add it as a remote.`, code: 'no-remote' } };
}
