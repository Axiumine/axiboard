// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository the Actions view reads: which remote of a folder, and what the account may do there.

import * as pr from './pull-requests';
import { reword } from './actions-rest';
import type { Failed, GqlAnswer, GqlRepository, Target } from './actions-types';

// --- The repository ---

export const REPO_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner url viewerPermission isArchived isFork
    defaultBranchRef { name }
  }
}`;

function repoInfo(repository: GqlRepository, target: Target) {
  const info = pr.repositoryInfo(repository);
  return {
    nameWithOwner: info.nameWithOwner,
    url: info.url,
    host: target.host,
    owner: target.owner,
    repo: target.repo,
    permission: info.permission,
    canWrite: info.canWrite && !repository.isArchived,
    isAdmin: info.permission === 'ADMIN',
    archived: !!repository.isArchived,
    fork: !!repository.isFork,
    defaultBranch: (repository.defaultBranchRef && repository.defaultBranchRef.name) || null,
  };
}

export async function readRepo(target: Target) {
  const answer = (await pr.graphql(target, REPO_QUERY, { owner: target.owner, repo: target.repo })) as GqlAnswer<{ repository: GqlRepository }>;
  if (!answer.ok) return reword(answer);
  return { ok: true as const, repo: repoInfo(answer.data.repository, target) };
}

export async function withTarget(dir: string, remote?: string | null): Promise<{ failure: Failed; target?: undefined } | { target: Target; failure?: undefined }> {
  const { target, failure } = await pr.targetFor(dir, remote || null);
  return failure ? { failure: reword(failure) } : { target };
}
